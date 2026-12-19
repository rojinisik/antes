/** The two earthquakes the site can replay. Measurements are fetched live, see sources.ts. */
export type Country = "turkiye" | "chile";

export const QUAKES = {
  turkiye: {
    at: 1_675_646_254, epicentre: [37.014, 37.226], // 6 February 2023, 01:17:34 UTC
    radii: [80, 160, 280], // contract zones for magnitude 7.5 to 7.9
    box: [25, 35, 45.5, 43], currency: "TRY",
    regions: ["MARAS", "GAZIANTEP", "HATAY", "ADIYAMAN", "ADANA", "URFA", "MALATYA", "ANKARA", "IZMIR"],
  },
  chile: {
    at: 1_267_252_451, epicentre: [-72.898, -36.122], // 27 February 2010, 06:34:11 UTC
    radii: [130, 260, 420], // contract zones for magnitude 8 and above
    box: [-77, -56, -66, -17], currency: "CLP",
    regions: ["CONCEPCION", "CHILLAN", "CONSTITUCION", "TALCA", "TEMUCO", "SANTIAGO", "VALPARAISO", "LA_SERENA", "PUERTO_MONTT"],
  },
} as const;

export const isCountry = (x: unknown): x is Country => x === "turkiye" || x === "chile";
