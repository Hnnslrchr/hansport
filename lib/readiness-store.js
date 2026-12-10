// Ablage der zuletzt gesendeten Bereitschaft (Morgen-Prüfung schreibt, Widget liest)
export const READY_PATH = 'sys/readiness.json';
export const romeDay = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(now);
