/**
 * The country an aircraft is registered in, from its registration's nationality mark (ICAO
 * Annex 7): "G-XWBN" is the United Kingdom's, "HA-LYG" Hungary's, "N712AV" the United States'.
 */

/** Nationality marks written before a dash, to ISO 3166 country codes: "mark=country", by the mark's shape. */
export const MARKS: ReadonlyMap<string, string> = new Map(
  [
    // Letters
    "C=CA D=DE F=FR G=GB I=IT M=IM P=KP Z=ZW",
    "AP=PK CC=CL CN=MA CP=BO CR=PT CS=PT CU=CU CX=UY DQ=FJ",
    "EC=ES EI=IE EJ=IE EK=AM EP=IR ER=MD ES=EE ET=ET EW=BY EX=KG EY=TJ EZ=TM",
    "HA=HU HB=CH HC=EC HH=HT HI=DO HK=CO HL=KR HP=PA HR=HN HS=TH HZ=SA",
    "JA=JP JU=MN JY=JO LN=NO LV=AR LX=LU LY=LT LZ=BG",
    "OB=PE OD=LB OE=AT OH=FI OK=CZ OM=SK OO=BE OY=DK",
    "PH=NL PJ=CW PK=ID PP=BR PR=BR PS=BR PT=BR PU=BR PZ=SR",
    "RA=RU RF=RU RP=PH SE=SE SP=PL ST=SD SU=EG SX=GR",
    "TC=TR TF=IS TG=GT TI=CR TJ=CM TL=CF TN=CG TR=GA TS=TN TT=TD TU=CI TY=BJ TZ=ML",
    "UK=UZ UN=KZ UP=KZ UR=UA VH=AU VN=VN VT=IN",
    "XA=MX XB=MX XC=MX XT=BF XU=KH XY=MM XZ=MM",
    "YA=AF YI=IQ YJ=VU YK=SY YL=LV YN=NI YR=RO YS=SV YU=RS",
    "ZA=AL ZK=NZ ZP=PY ZS=ZA ZT=ZA ZU=ZA",
    "A4O=OM A9C=BH RDPL=LA T8A=PW",
    // A letter and a digit
    "A2=BW A3=TO A5=BT A6=AE A7=QA A8=LR C2=NR C3=AD C5=GM C6=BS C9=MZ",
    "D2=AO D4=CV D6=KM E3=ER E5=CK E7=BA H4=SB J2=DJ J3=GD J5=GW J6=LC J7=DM J8=VC",
    "P2=PG P4=AW S2=BD S5=SI S7=SC S9=ST T2=TV T3=KI T7=SM T9=BA",
    "V2=AG V3=BZ V4=KN V5=NA V6=FM V7=MH V8=BN Z3=MK",
    // A digit and a letter
    "3A=MC 3B=MU 3C=GQ 3D=SZ 3X=GN 4K=AZ 4L=GE 4O=ME 4R=LK 4X=IL",
    "5A=LY 5B=CY 5H=TZ 5N=NG 5R=MG 5T=MR 5U=NE 5V=TG 5W=WS 5X=UG 5Y=KE",
    "6O=SO 6V=SN 6Y=JM 7O=YE 7P=LS 7Q=MW 7T=DZ 8P=BB 8Q=MV 8R=GY",
    "9A=HR 9G=GH 9H=MT 9J=ZM 9K=KW 9L=SL 9M=MY 9N=NP 9Q=CD 9U=BI 9V=SG 9XR=RW 9Y=TT",
  ]
    .join(" ")
    .split(" ")
    .map((pair) => pair.split("=") as [string, string]),
);

/**
 * The ISO 3166 code of the country a registration belongs to, or null when it isn't one the app
 * knows (military serials such as "MM62293", or a mark not listed). Most marks come before a dash;
 * the United States (N), Japan (JA) and South Korea (HL) write none. B is China's, except Hong
 * Kong's B-H, B-K and B-L, Macau's B-M and Taiwan's five digits; VP-B and VQ-B are Bermuda's,
 * VP-C the Cayman Islands'.
 */
export function registrationCountry(reg: string | null | undefined): string | null {
  const r = reg?.trim().toUpperCase();
  if (!r) return null;
  const dash = r.indexOf("-");
  if (dash < 0) {
    if (/^N[1-9][0-9A-Z]{0,4}$/.test(r)) return "US";
    if (/^JA[0-9A-Z]{4}$/.test(r)) return "JP";
    if (/^HL[0-9]{4}$/.test(r)) return "KR";
    return null;
  }
  const mark = r.slice(0, dash);
  const rest = r.slice(dash + 1);
  if (mark === "B") {
    if (/^[HKL]/.test(rest)) return "HK";
    if (rest.startsWith("M")) return "MO";
    if (/^\d{5}$/.test(rest)) return "TW";
    return "CN";
  }
  if (mark === "VP" || mark === "VQ") return rest.startsWith("B") ? "BM" : mark === "VP" && rest.startsWith("C") ? "KY" : null;
  return MARKS.get(mark) ?? null;
}
