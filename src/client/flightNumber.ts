/**
 * Whether what's typed could be a flight number or callsign: an airline code (two characters, IATA,
 * or three letters, ICAO) and a number, a space allowed between ("AT270", "RAM 270", "ba256").
 */
export const looksLikeFlight = (text: string) => /^\s*(?:[A-Z]{3}|[A-Z0-9]{2})\s?\d[A-Z0-9]{0,4}\s*$/i.test(text) && /[A-Z]/i.test(text.trim().slice(0, 2));
