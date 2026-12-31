const webpush = require("web-push");

const PARIS_TIME_ZONE = "Europe/Paris";

function restUrl(path) {
  return `${process.env.SUPABASE_URL}/rest/v1/${path}`;
}

function headers() {
  return {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
}

async function rest(path) {
  const response = await fetch(restUrl(path), { headers: headers() });
  if (!response.ok) {
    throw new Error(`Supabase ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function parisDateAndTime(reference = new Date()) {
  const now = new Date();
  const dateParts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: PARIS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const timeParts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: PARIS_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = (parts) => Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = values(dateParts);
  const time = values(timeParts);
  return {
    date: `${date.year}-${date.month}-${date.day}`,
    time: `${time.hour}:${time.minute}`,
    now,
  };
}

function parisOffsetMinutes(reference) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("fr-FR", {
      timeZone: PARIS_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(reference).map((part) => [part.type, part.value]),
  );
  const representedAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((representedAsUtc - reference.getTime()) / 60000);
}

function startedWithinThreeMinutes(block, date, now) {
  if (block.type !== "task") return false;
  const startTime = String(block.start_time).slice(0, 5);
  const taskDates =
    block.repeat_type === "date"
      ? [block.date]
      : [date, addParisDays(date, -1)].filter((candidate) =>
          block.days.includes(parisWeekday(candidate)),
        );
  if (!taskDates.length) return false;
  const offset = parisOffsetMinutes(now);
  const [hour, minute] = startTime.split(":").map(Number);
  return taskDates.some((taskDate) => {
    const [year, month, day] = taskDate.split("-").map(Number);
    const startUtc =
      Date.UTC(year, month - 1, day, hour, minute) - offset * 60000;
    const elapsed = now.getTime() - startUtc;
    return elapsed >= 0 && elapsed < 3 * 60 * 1000;
  });
}

function parisWeekday(date) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
}

function addParisDays(date, amount) {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day, 12));
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}

function errorDetails(error) {
  return {
    code: error?.statusCode || error?.code || null,
    message: error?.message || String(error),
  };
}

module.exports = async function handler(request, response) {
  if (request.method !== "GET") {
    return response.status(405).json({ error: "Méthode non autorisée" });
  }
  const secret =
    request.headers["x-cron-secret"] ||
    request.headers.authorization?.replace(/^Bearer /, "");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return response.status(401).json({ error: "Secret cron invalide" });
  }
  if (
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY ||
    !process.env.VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY
  ) {
    return response.status(500).json({ error: "Configuration notifications incomplète" });
  }

  try {
    webpush.setVapidDetails(
      "mailto:clemv490@gmail.com",
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    const requestUrl = new URL(request.url || "/", "https://dayblock.vercel.app");
    const testMode =
      requestUrl.searchParams.get("test") === "1" ||
      request.headers["x-dayblock-test"] === "1";
    const now = new Date();
    const paris = parisDateAndTime(now);
    const { date } = paris;
    const [blocks, subscriptions, completions, logs, settings, exceptions] = await Promise.all([
      rest("blocks?select=*"),
      rest("push_subscriptions?select=*"),
      rest(`completions?select=block_id,date,status&date=eq.${date}`),
      rest(`notification_log?select=block_id,date&date=eq.${date}`),
      rest("settings?select=user_id,notifications_enabled"),
      rest("exceptions?select=block_id,date,deleted,block_data").catch((error) => {
        console.error("Lecture des exceptions impossible.", error);
        return [];
      }),
    ]);
    const enabledUsers = new Set(
      settings.filter((setting) => setting.notifications_enabled).map((setting) => setting.user_id),
    );
    const completed = new Set(
      completions
        .filter((completion) => ["done", "partial"].includes(completion.status))
        .map((completion) => `${completion.block_id}:${completion.date}`),
    );
    const alreadySent = new Set(
      logs.map((log) => `${log.block_id}:${log.date}`),
    );

    const diagnostic = {
      serverTime: now.toISOString(),
      parisTime: `${paris.date} ${paris.time}`,
      testMode,
      tasksFound: 0,
      subscriptions: subscriptions.length,
      successfulSends: 0,
      errors: [],
    };

    if (testMode) {
      const testPayload = JSON.stringify({
        title: "Test Dayblock",
        body: "La notification push fonctionne.",
        url: "/#aujourd-hui",
      });
      const testResults = await Promise.allSettled(
        subscriptions.map((subscription) =>
          webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            testPayload,
          ),
        ),
      );
      diagnostic.successfulSends = testResults.filter(
        (result) => result.status === "fulfilled",
      ).length;
      diagnostic.errors = testResults
        .filter((result) => result.status === "rejected")
        .map((result) => errorDetails(result.reason));
      return response.status(200).json(diagnostic);
    }

    const taskCandidates = [];
    for (const original of blocks) {
      // Les modifications « uniquement ce jour » s'appliquent aussi aux notifications.
      const exception = exceptions.find(
        (item) => item.block_id === original.id && item.date === date,
      );
      if (exception?.deleted) continue;
      const override = exception?.block_data;
      const block = override
        ? { ...original, title: override.title, type: override.type, start_time: override.start }
        : original;
      if (
        block.type !== "task" ||
        !enabledUsers.has(block.user_id) ||
        !startedWithinThreeMinutes(block, date, now)
      ) continue;
      taskCandidates.push(block);
      const key = `${block.id}:${date}`;
      if (completed.has(key) || alreadySent.has(key)) continue;
      const hasSubscription = subscriptions.some(
        (item) => item.user_id === block.user_id,
      );
      if (!hasSubscription) continue;
      const blockSubscriptions = subscriptions.filter(
        (item) => item.user_id === block.user_id,
      );
      const sendResults = await Promise.allSettled(
        blockSubscriptions.map((subscription) =>
          webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            JSON.stringify({
              title: "Une tâche commence",
              body: block.title,
              url: "/#aujourd-hui",
            }),
          ),
        ),
      );
      diagnostic.successfulSends += sendResults.filter(
        (result) => result.status === "fulfilled",
      ).length;
      diagnostic.errors.push(
        ...sendResults
          .filter((result) => result.status === "rejected")
          .map((result) => errorDetails(result.reason)),
      );
      if (sendResults.some((result) => result.status === "fulfilled")) {
        const logResponse = await fetch(restUrl("notification_log"), {
          method: "POST",
          headers: {
            ...headers(),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            user_id: block.user_id,
            block_id: block.id,
            date,
          }),
        });
        if (!logResponse.ok) {
          diagnostic.errors.push({
            code: logResponse.status,
            message: `Échec de l’écriture notification_log: ${await logResponse.text()}`,
          });
        }
      }
    }
    diagnostic.tasksFound = taskCandidates.length;
    if (diagnostic.errors.length) {
      console.error("Échecs Web Push.", diagnostic.errors);
    }
    return response.status(200).json(diagnostic);
  } catch (error) {
    console.error("Notification cron échouée.", error);
    return response.status(500).json({ error: "Envoi des notifications échoué" });
  }
};
