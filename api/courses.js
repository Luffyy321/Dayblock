const CACHE_ID = "pronote";
const CACHE_DURATION_MS = 60 * 60 * 1000;

function unfoldIcs(value) {
  return value.replace(/\r?\n[ \t]/g, "");
}

function parseIcsDate(value) {
  const compact = value.split(";").pop();
  const match = compact.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  if (utc) return new Date(utcGuess);

  const parisFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    parisFormatter.formatToParts(new Date(utcGuess)).map((part) => [part.type, part.value]),
  );
  const representedAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const offset = representedAsUtc - utcGuess;
  return new Date(utcGuess - offset);
}

function parseIcal(ical) {
  const events = [];
  const unfolded = unfoldIcs(ical);
  for (const eventText of unfolded.split(/BEGIN:VEVENT\r?\n/i)) {
    if (!eventText.toUpperCase().includes("END:VEVENT")) continue;
    const properties = {};
    for (const line of eventText.split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator < 0) continue;
      const key = line.slice(0, separator).toUpperCase();
      const value = line.slice(separator + 1);
      if (key.startsWith("DTSTART")) properties.dtstart = value;
      else if (key.startsWith("DTEND")) properties.dtend = value;
      else if (key === "SUMMARY") properties.summary = value;
      else if (key === "LOCATION") properties.location = value;
      else if (key === "STATUS") properties.status = value;
    }
    if (properties.status?.toUpperCase() === "CANCELLED") continue;
    const start = parseIcsDate(properties.dtstart);
    const end = parseIcsDate(properties.dtend);
    if (!start || !end) continue;
    events.push({
      title: properties.summary?.replace(/\\,/g, ",").replace(/\\;/g, ";") || "Cours",
      room: properties.location?.replace(/\\,/g, ",").replace(/\\;/g, ";") || "",
      start: start.toISOString(),
      end: end.toISOString(),
    });
  }
  return events;
}

async function verifySession(request) {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return null;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    throw new Error("Configuration Supabase manquante");
  }
  const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: process.env.SUPABASE_ANON_KEY,
      Authorization: authorization,
    },
  });
  if (!response.ok) return null;
  return response.json();
}

async function getCache() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Configuration du cache Supabase manquante");
  }
  const response = await fetch(
    `${process.env.SUPABASE_URL}/rest/v1/courses_cache?id=eq.${CACHE_ID}&select=payload,fetched_at`,
    {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Lecture du cache Supabase échouée: ${detail}`);
  }
  const rows = await response.json();
  return rows[0] || null;
}

async function saveCache(courses) {
  const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/courses_cache`, {
    method: "POST",
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      id: CACHE_ID,
      payload: courses,
      fetched_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Écriture du cache Supabase échouée: ${detail}`);
  }
}

module.exports = async function handler(request, response) {
  if (request.method !== "GET") {
    return response.status(405).json({ error: "Méthode non autorisée" });
  }
  const missingEnvironment = [
    ["SUPABASE_URL", process.env.SUPABASE_URL],
    ["SUPABASE_ANON_KEY", process.env.SUPABASE_ANON_KEY],
    ["SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY],
    ["ICAL_URL", process.env.ICAL_URL],
  ].filter(([, value]) => !value);
  if (missingEnvironment.length) {
    console.error("Variables d'environnement manquantes.", missingEnvironment.map(([name]) => name));
    return response.status(500).json({
      error: "Configuration serveur incomplète",
      missing: missingEnvironment.map(([name]) => name),
    });
  }

  const user = await verifySession(request);
  if (!user) {
    return response.status(401).json({ error: "Session requise" });
  }

  const cached = await getCache();
  const cacheAge = cached
    ? Date.now() - new Date(cached.fetched_at).getTime()
    : Number.POSITIVE_INFINITY;
  if (!request.query?.refresh && cached && cacheAge < CACHE_DURATION_MS) {
    return response.status(200).json({
      courses: cached.payload,
      cached: true,
      fetchedAt: cached.fetched_at,
    });
  }

  try {
    if (!process.env.ICAL_URL) throw new Error("ICAL_URL manquante");
    const icalResponse = await fetch(process.env.ICAL_URL);
    if (!icalResponse.ok) throw new Error(`iCal HTTP ${icalResponse.status}`);
    const courses = parseIcal(await icalResponse.text());
    await saveCache(courses);
    return response.status(200).json({
      courses,
      cached: false,
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (cached) {
      return response.status(200).json({
        courses: cached.payload,
        cached: true,
        fetchedAt: cached.fetched_at,
        stale: true,
      });
    }
    console.error("Chargement iCal échoué.", error);
    return response.status(502).json({ error: "Impossible de charger les cours" });
  }
};
