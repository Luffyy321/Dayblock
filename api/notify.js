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

function parisDateAndTime() {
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
  };
}

function matchingBlock(block, date, time) {
  if (block.type !== "task") return false;
  const startTime = String(block.start_time).slice(0, 5);
  if (block.repeat_type === "date") return block.date === date && startTime === time;
  const day = new Date(`${date}T12:00:00`).getDay();
  return block.days.includes(day) && startTime === time;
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
    const { date, time } = parisDateAndTime();
    const [blocks, subscriptions, completions, logs, settings] = await Promise.all([
      rest("blocks?select=*"),
      rest("push_subscriptions?select=*"),
      rest(`completions?select=block_id,date,status&date=eq.${date}`),
      rest(`notification_log?select=block_id,date&date=eq.${date}`),
      rest("settings?select=user_id,notifications_enabled"),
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

    const sends = [];
    for (const block of blocks) {
      if (
        block.type !== "task" ||
        !enabledUsers.has(block.user_id) ||
        !matchingBlock(block, date, time)
      ) continue;
      const key = `${block.id}:${date}`;
      if (completed.has(key) || alreadySent.has(key)) continue;
      const hasSubscription = subscriptions.some(
        (item) => item.user_id === block.user_id,
      );
      if (!hasSubscription) continue;
      for (const subscription of subscriptions.filter(
        (item) => item.user_id === block.user_id,
      )) {
        sends.push(
          webpush
            .sendNotification(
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
            )
            .then(async () => {
              await fetch(restUrl("notification_log"), {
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
            }),
        );
      }
    }
    const sendResults = await Promise.allSettled(sends);
    const failures = sendResults
      .filter((result) => result.status === "rejected")
      .map((result) => String(result.reason?.message || result.reason));
    if (failures.length) {
      console.error("Échecs Web Push.", failures);
    }
    return response.status(200).json({
      sent: sendResults.filter((result) => result.status === "fulfilled").length,
      failed: failures,
      candidates: sends.length,
    });
  } catch (error) {
    console.error("Notification cron échouée.", error);
    return response.status(500).json({ error: "Envoi des notifications échoué" });
  }
};
