type Fields = Record<string, unknown>;

const SECRET = /(authorization|api[-_]?key|password|secret|token|cookie|database_url|redis_url)/i;

function clean(fields: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => {
      if (SECRET.test(k)) return [k, "[redacted]"];
      if (v instanceof Error) return [k, { name: v.name, message: v.message, stack: v.stack }];
      return [k, v];
    }),
  );
}

function write(level: "info" | "warn" | "error", message: string, fields: Fields = {}) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), message, ...clean(fields) });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}

export const log = {
  info: (message: string, fields?: Fields) => write("info", message, fields),
  warn: (message: string, fields?: Fields) => write("warn", message, fields),
  error: (message: string, fields?: Fields) => write("error", message, fields),
};
