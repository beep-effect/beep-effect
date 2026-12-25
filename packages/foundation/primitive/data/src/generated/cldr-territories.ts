/**
 * Generated Unicode CLDR territory and continent data.
 *
 * Source release: 48.2.0
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Stable source metadata for the Unicode CLDR territory data release.
 *
 * **Example** (Read the CLDR release metadata)
 *
 * ```ts
 * import { TerritoryDataMetadata } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(TerritoryDataMetadata.releaseTag === "48.2.0")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryDataMetadata = {
  releaseTag: "48.2.0",
  cldrVersion: "48",
  unicodeVersion: "16.0.0",
  sources: [
    {
      id: "cldr-latest-release",
      url: "https://api.github.com/repos/unicode-org/cldr-json/releases/latest",
      sha256: "6a8717fc1e4823c2d98911695435e96113ab3bb4f9ef53912c65e408fd33e285",
      version: "48.2.0",
      published: "2026-03-17T00:27:05Z"
    },
    {
      id: "cldr-containment",
      url: "https://raw.githubusercontent.com/unicode-org/cldr-json/48.2.0/cldr-json/cldr-core/supplemental/territoryContainment.json",
      sha256: "9f7d2eed5278ebb7c302b7536e391708b237945c314d09a206c632c2fab45ee2",
      version: "48.2.0"
    },
    {
      id: "cldr-info",
      url: "https://raw.githubusercontent.com/unicode-org/cldr-json/48.2.0/cldr-json/cldr-core/supplemental/territoryInfo.json",
      sha256: "b50369a0e1f5434c942dfe45064b39f488604ca0cedac5117e993248c19f2c0a",
      version: "48.2.0"
    },
    {
      id: "cldr-names",
      url: "https://raw.githubusercontent.com/unicode-org/cldr-json/48.2.0/cldr-json/cldr-localenames-full/main/en/territories.json",
      sha256: "158c1d575308f7e46912edbeda435c8fe2ef5dad280798231f3a432e406b1807",
      version: "48.2.0"
    }
  ]
} as const;

/**
 * CLDR JSON release tag used for this generated module.
 *
 * **Example** (Read the CLDR release tag)
 *
 * ```ts
 * import { TerritoryDataReleaseTag } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(TerritoryDataReleaseTag === "48.2.0")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryDataReleaseTag = "48.2.0" as const;

/**
 * Normalized CLDR territory entries.
 *
 * **Example** (Find a territory entry by code)
 *
 * ```ts
 * import { TerritoryDataValues } from "@beep/data/generated/cldr-territories"
 *
 * const sample = TerritoryDataValues.find((entry) => entry.code === "AC")
 * console.assert(sample?.name === "Ascension Island")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryDataValues = [
  {
    code: "AC",
    name: "Ascension Island",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "AD",
    name: "Andorra",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "AF",
    name: "Afghanistan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "AG",
    name: "Antigua & Barbuda",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "AI",
    name: "Anguilla",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "AL",
    name: "Albania",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "AM",
    name: "Armenia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "AO",
    name: "Angola",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "AQ",
    name: "Antarctica",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "AR",
    name: "Argentina",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "AS",
    name: "American Samoa",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "AT",
    name: "Austria",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "AU",
    name: "Australia",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "AW",
    name: "Aruba",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "AX",
    name: "Åland Islands",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "AZ",
    name: "Azerbaijan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "BA",
    name: "Bosnia & Herzegovina",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "BB",
    name: "Barbados",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BD",
    name: "Bangladesh",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "BE",
    name: "Belgium",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "BF",
    name: "Burkina Faso",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "BG",
    name: "Bulgaria",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "BH",
    name: "Bahrain",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "BI",
    name: "Burundi",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "BJ",
    name: "Benin",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "BL",
    name: "St. Barthélemy",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BM",
    name: "Bermuda",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BN",
    name: "Brunei",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "BO",
    name: "Bolivia",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BQ",
    name: "Caribbean Netherlands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BR",
    name: "Brazil",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BS",
    name: "Bahamas",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BT",
    name: "Bhutan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "BV",
    name: "Bouvet Island",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "BW",
    name: "Botswana",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "BY",
    name: "Belarus",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "BZ",
    name: "Belize",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CA",
    name: "Canada",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CC",
    name: "Cocos (Keeling) Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "CD",
    name: "Congo - Kinshasa",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CF",
    name: "Central African Republic",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CG",
    name: "Congo - Brazzaville",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CH",
    name: "Switzerland",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "CI",
    name: "Côte d’Ivoire",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CK",
    name: "Cook Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "CL",
    name: "Chile",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CM",
    name: "Cameroon",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CN",
    name: "China",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "CO",
    name: "Colombia",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CP",
    name: "Clipperton Island",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "CQ",
    name: "Sark",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "CR",
    name: "Costa Rica",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CU",
    name: "Cuba",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CV",
    name: "Cape Verde",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "CW",
    name: "Curaçao",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "CX",
    name: "Christmas Island",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "CY",
    name: "Cyprus",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "CZ",
    name: "Czechia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "DE",
    name: "Germany",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "DG",
    name: "Diego Garcia",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "DJ",
    name: "Djibouti",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "DK",
    name: "Denmark",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "DM",
    name: "Dominica",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "DO",
    name: "Dominican Republic",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "DZ",
    name: "Algeria",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "EA",
    name: "Ceuta & Melilla",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "EC",
    name: "Ecuador",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "EE",
    name: "Estonia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "EG",
    name: "Egypt",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "EH",
    name: "Western Sahara",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ER",
    name: "Eritrea",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ES",
    name: "Spain",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "ET",
    name: "Ethiopia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "FI",
    name: "Finland",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "FJ",
    name: "Fiji",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "FK",
    name: "Falkland Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "FM",
    name: "Micronesia",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "FO",
    name: "Faroe Islands",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "FR",
    name: "France",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "GA",
    name: "Gabon",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GB",
    name: "United Kingdom",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "GD",
    name: "Grenada",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GE",
    name: "Georgia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "GF",
    name: "French Guiana",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GG",
    name: "Guernsey",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "GH",
    name: "Ghana",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GI",
    name: "Gibraltar",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "GL",
    name: "Greenland",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GM",
    name: "Gambia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GN",
    name: "Guinea",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GP",
    name: "Guadeloupe",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GQ",
    name: "Equatorial Guinea",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GR",
    name: "Greece",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "GS",
    name: "South Georgia & South Sandwich Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GT",
    name: "Guatemala",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "GU",
    name: "Guam",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "GW",
    name: "Guinea-Bissau",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "GY",
    name: "Guyana",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "HK",
    name: "Hong Kong SAR China",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "HM",
    name: "Heard & McDonald Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "HN",
    name: "Honduras",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "HR",
    name: "Croatia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "HT",
    name: "Haiti",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "HU",
    name: "Hungary",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "IC",
    name: "Canary Islands",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ID",
    name: "Indonesia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "IE",
    name: "Ireland",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "IL",
    name: "Israel",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "IM",
    name: "Isle of Man",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "IN",
    name: "India",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "IO",
    name: "British Indian Ocean Territory",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "IQ",
    name: "Iraq",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "IR",
    name: "Iran",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "IS",
    name: "Iceland",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "IT",
    name: "Italy",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "JE",
    name: "Jersey",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "JM",
    name: "Jamaica",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "JO",
    name: "Jordan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "JP",
    name: "Japan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KE",
    name: "Kenya",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "KG",
    name: "Kyrgyzstan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KH",
    name: "Cambodia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KI",
    name: "Kiribati",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "KM",
    name: "Comoros",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "KN",
    name: "St. Kitts & Nevis",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "KP",
    name: "North Korea",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KR",
    name: "South Korea",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KW",
    name: "Kuwait",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "KY",
    name: "Cayman Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "KZ",
    name: "Kazakhstan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "LA",
    name: "Laos",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "LB",
    name: "Lebanon",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "LC",
    name: "St. Lucia",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "LI",
    name: "Liechtenstein",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "LK",
    name: "Sri Lanka",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "LR",
    name: "Liberia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "LS",
    name: "Lesotho",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "LT",
    name: "Lithuania",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "LU",
    name: "Luxembourg",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "LV",
    name: "Latvia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "LY",
    name: "Libya",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MA",
    name: "Morocco",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MC",
    name: "Monaco",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "MD",
    name: "Moldova",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "ME",
    name: "Montenegro",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "MF",
    name: "St. Martin",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "MG",
    name: "Madagascar",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MH",
    name: "Marshall Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "MK",
    name: "North Macedonia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "ML",
    name: "Mali",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MM",
    name: "Myanmar (Burma)",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "MN",
    name: "Mongolia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "MO",
    name: "Macao SAR China",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "MP",
    name: "Northern Mariana Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "MQ",
    name: "Martinique",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "MR",
    name: "Mauritania",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MS",
    name: "Montserrat",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "MT",
    name: "Malta",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "MU",
    name: "Mauritius",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MV",
    name: "Maldives",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "MW",
    name: "Malawi",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "MX",
    name: "Mexico",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "MY",
    name: "Malaysia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "MZ",
    name: "Mozambique",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "NA",
    name: "Namibia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "NC",
    name: "New Caledonia",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "NE",
    name: "Niger",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "NF",
    name: "Norfolk Island",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "NG",
    name: "Nigeria",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "NI",
    name: "Nicaragua",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "NL",
    name: "Netherlands",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "NO",
    name: "Norway",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "NP",
    name: "Nepal",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "NR",
    name: "Nauru",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "NU",
    name: "Niue",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "NZ",
    name: "New Zealand",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "OM",
    name: "Oman",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "PA",
    name: "Panama",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "PE",
    name: "Peru",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "PF",
    name: "French Polynesia",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "PG",
    name: "Papua New Guinea",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "PH",
    name: "Philippines",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "PK",
    name: "Pakistan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "PL",
    name: "Poland",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "PM",
    name: "St. Pierre & Miquelon",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "PN",
    name: "Pitcairn Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "PR",
    name: "Puerto Rico",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "PS",
    name: "Palestinian Territories",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "PT",
    name: "Portugal",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "PW",
    name: "Palau",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "PY",
    name: "Paraguay",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "QA",
    name: "Qatar",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "RE",
    name: "Réunion",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "RO",
    name: "Romania",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "RS",
    name: "Serbia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "RU",
    name: "Russia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "RW",
    name: "Rwanda",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SA",
    name: "Saudi Arabia",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "SB",
    name: "Solomon Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "SC",
    name: "Seychelles",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SD",
    name: "Sudan",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SE",
    name: "Sweden",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "SG",
    name: "Singapore",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "SH",
    name: "St. Helena",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SI",
    name: "Slovenia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "SJ",
    name: "Svalbard & Jan Mayen",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "SK",
    name: "Slovakia",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "SL",
    name: "Sierra Leone",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SM",
    name: "San Marino",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "SN",
    name: "Senegal",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SO",
    name: "Somalia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SR",
    name: "Suriname",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "SS",
    name: "South Sudan",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ST",
    name: "São Tomé & Príncipe",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "SV",
    name: "El Salvador",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "SX",
    name: "Sint Maarten",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "SY",
    name: "Syria",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "SZ",
    name: "Eswatini",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "TA",
    name: "Tristan da Cunha",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "TC",
    name: "Turks & Caicos Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "TD",
    name: "Chad",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "TF",
    name: "French Southern Territories",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "TG",
    name: "Togo",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "TH",
    name: "Thailand",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TJ",
    name: "Tajikistan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TK",
    name: "Tokelau",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "TL",
    name: "Timor-Leste",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TM",
    name: "Turkmenistan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TN",
    name: "Tunisia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "TO",
    name: "Tonga",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "TR",
    name: "Türkiye",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TT",
    name: "Trinidad & Tobago",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "TV",
    name: "Tuvalu",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "TW",
    name: "Taiwan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "TZ",
    name: "Tanzania",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "UA",
    name: "Ukraine",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "UG",
    name: "Uganda",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "UM",
    name: "U.S. Outlying Islands",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "US",
    name: "United States",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "UY",
    name: "Uruguay",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "UZ",
    name: "Uzbekistan",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "VA",
    name: "Vatican City",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "VC",
    name: "St. Vincent & Grenadines",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "VE",
    name: "Venezuela",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "VG",
    name: "British Virgin Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "VI",
    name: "U.S. Virgin Islands",
    continentCode: "019",
    continentName: "Americas"
  },
  {
    code: "VN",
    name: "Vietnam",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "VU",
    name: "Vanuatu",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "WF",
    name: "Wallis & Futuna",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "WS",
    name: "Samoa",
    continentCode: "009",
    continentName: "Oceania"
  },
  {
    code: "XK",
    name: "Kosovo",
    continentCode: "150",
    continentName: "Europe"
  },
  {
    code: "YE",
    name: "Yemen",
    continentCode: "142",
    continentName: "Asia"
  },
  {
    code: "YT",
    name: "Mayotte",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ZA",
    name: "South Africa",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ZM",
    name: "Zambia",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ZW",
    name: "Zimbabwe",
    continentCode: "002",
    continentName: "Africa"
  },
  {
    code: "ZZ",
    name: "Unknown Region",
    continentCode: "001",
    continentName: "world"
  }
] as const;

/**
 * CLDR territory code literals.
 *
 * **Example** (Check a territory code literal)
 *
 * ```ts
 * import { TerritoryCodeValues } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(TerritoryCodeValues.includes("AC"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryCodeValues = [
  "AC",
  "AD",
  "AE",
  "AF",
  "AG",
  "AI",
  "AL",
  "AM",
  "AO",
  "AQ",
  "AR",
  "AS",
  "AT",
  "AU",
  "AW",
  "AX",
  "AZ",
  "BA",
  "BB",
  "BD",
  "BE",
  "BF",
  "BG",
  "BH",
  "BI",
  "BJ",
  "BL",
  "BM",
  "BN",
  "BO",
  "BQ",
  "BR",
  "BS",
  "BT",
  "BV",
  "BW",
  "BY",
  "BZ",
  "CA",
  "CC",
  "CD",
  "CF",
  "CG",
  "CH",
  "CI",
  "CK",
  "CL",
  "CM",
  "CN",
  "CO",
  "CP",
  "CQ",
  "CR",
  "CU",
  "CV",
  "CW",
  "CX",
  "CY",
  "CZ",
  "DE",
  "DG",
  "DJ",
  "DK",
  "DM",
  "DO",
  "DZ",
  "EA",
  "EC",
  "EE",
  "EG",
  "EH",
  "ER",
  "ES",
  "ET",
  "FI",
  "FJ",
  "FK",
  "FM",
  "FO",
  "FR",
  "GA",
  "GB",
  "GD",
  "GE",
  "GF",
  "GG",
  "GH",
  "GI",
  "GL",
  "GM",
  "GN",
  "GP",
  "GQ",
  "GR",
  "GS",
  "GT",
  "GU",
  "GW",
  "GY",
  "HK",
  "HM",
  "HN",
  "HR",
  "HT",
  "HU",
  "IC",
  "ID",
  "IE",
  "IL",
  "IM",
  "IN",
  "IO",
  "IQ",
  "IR",
  "IS",
  "IT",
  "JE",
  "JM",
  "JO",
  "JP",
  "KE",
  "KG",
  "KH",
  "KI",
  "KM",
  "KN",
  "KP",
  "KR",
  "KW",
  "KY",
  "KZ",
  "LA",
  "LB",
  "LC",
  "LI",
  "LK",
  "LR",
  "LS",
  "LT",
  "LU",
  "LV",
  "LY",
  "MA",
  "MC",
  "MD",
  "ME",
  "MF",
  "MG",
  "MH",
  "MK",
  "ML",
  "MM",
  "MN",
  "MO",
  "MP",
  "MQ",
  "MR",
  "MS",
  "MT",
  "MU",
  "MV",
  "MW",
  "MX",
  "MY",
  "MZ",
  "NA",
  "NC",
  "NE",
  "NF",
  "NG",
  "NI",
  "NL",
  "NO",
  "NP",
  "NR",
  "NU",
  "NZ",
  "OM",
  "PA",
  "PE",
  "PF",
  "PG",
  "PH",
  "PK",
  "PL",
  "PM",
  "PN",
  "PR",
  "PS",
  "PT",
  "PW",
  "PY",
  "QA",
  "RE",
  "RO",
  "RS",
  "RU",
  "RW",
  "SA",
  "SB",
  "SC",
  "SD",
  "SE",
  "SG",
  "SH",
  "SI",
  "SJ",
  "SK",
  "SL",
  "SM",
  "SN",
  "SO",
  "SR",
  "SS",
  "ST",
  "SV",
  "SX",
  "SY",
  "SZ",
  "TA",
  "TC",
  "TD",
  "TF",
  "TG",
  "TH",
  "TJ",
  "TK",
  "TL",
  "TM",
  "TN",
  "TO",
  "TR",
  "TT",
  "TV",
  "TW",
  "TZ",
  "UA",
  "UG",
  "UM",
  "US",
  "UY",
  "UZ",
  "VA",
  "VC",
  "VE",
  "VG",
  "VI",
  "VN",
  "VU",
  "WF",
  "WS",
  "XK",
  "YE",
  "YT",
  "ZA",
  "ZM",
  "ZW",
  "ZZ"
] as const;

/**
 * CLDR territory names keyed by territory code.
 *
 * **Example** (Look up a territory name by code)
 *
 * ```ts
 * import { TerritoryDataNameByCode } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(TerritoryDataNameByCode.AC === "Ascension Island")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryDataNameByCode = {
  AC: "Ascension Island",
  AD: "Andorra",
  AE: "United Arab Emirates",
  AF: "Afghanistan",
  AG: "Antigua & Barbuda",
  AI: "Anguilla",
  AL: "Albania",
  AM: "Armenia",
  AO: "Angola",
  AQ: "Antarctica",
  AR: "Argentina",
  AS: "American Samoa",
  AT: "Austria",
  AU: "Australia",
  AW: "Aruba",
  AX: "Åland Islands",
  AZ: "Azerbaijan",
  BA: "Bosnia & Herzegovina",
  BB: "Barbados",
  BD: "Bangladesh",
  BE: "Belgium",
  BF: "Burkina Faso",
  BG: "Bulgaria",
  BH: "Bahrain",
  BI: "Burundi",
  BJ: "Benin",
  BL: "St. Barthélemy",
  BM: "Bermuda",
  BN: "Brunei",
  BO: "Bolivia",
  BQ: "Caribbean Netherlands",
  BR: "Brazil",
  BS: "Bahamas",
  BT: "Bhutan",
  BV: "Bouvet Island",
  BW: "Botswana",
  BY: "Belarus",
  BZ: "Belize",
  CA: "Canada",
  CC: "Cocos (Keeling) Islands",
  CD: "Congo - Kinshasa",
  CF: "Central African Republic",
  CG: "Congo - Brazzaville",
  CH: "Switzerland",
  CI: "Côte d’Ivoire",
  CK: "Cook Islands",
  CL: "Chile",
  CM: "Cameroon",
  CN: "China",
  CO: "Colombia",
  CP: "Clipperton Island",
  CQ: "Sark",
  CR: "Costa Rica",
  CU: "Cuba",
  CV: "Cape Verde",
  CW: "Curaçao",
  CX: "Christmas Island",
  CY: "Cyprus",
  CZ: "Czechia",
  DE: "Germany",
  DG: "Diego Garcia",
  DJ: "Djibouti",
  DK: "Denmark",
  DM: "Dominica",
  DO: "Dominican Republic",
  DZ: "Algeria",
  EA: "Ceuta & Melilla",
  EC: "Ecuador",
  EE: "Estonia",
  EG: "Egypt",
  EH: "Western Sahara",
  ER: "Eritrea",
  ES: "Spain",
  ET: "Ethiopia",
  FI: "Finland",
  FJ: "Fiji",
  FK: "Falkland Islands",
  FM: "Micronesia",
  FO: "Faroe Islands",
  FR: "France",
  GA: "Gabon",
  GB: "United Kingdom",
  GD: "Grenada",
  GE: "Georgia",
  GF: "French Guiana",
  GG: "Guernsey",
  GH: "Ghana",
  GI: "Gibraltar",
  GL: "Greenland",
  GM: "Gambia",
  GN: "Guinea",
  GP: "Guadeloupe",
  GQ: "Equatorial Guinea",
  GR: "Greece",
  GS: "South Georgia & South Sandwich Islands",
  GT: "Guatemala",
  GU: "Guam",
  GW: "Guinea-Bissau",
  GY: "Guyana",
  HK: "Hong Kong SAR China",
  HM: "Heard & McDonald Islands",
  HN: "Honduras",
  HR: "Croatia",
  HT: "Haiti",
  HU: "Hungary",
  IC: "Canary Islands",
  ID: "Indonesia",
  IE: "Ireland",
  IL: "Israel",
  IM: "Isle of Man",
  IN: "India",
  IO: "British Indian Ocean Territory",
  IQ: "Iraq",
  IR: "Iran",
  IS: "Iceland",
  IT: "Italy",
  JE: "Jersey",
  JM: "Jamaica",
  JO: "Jordan",
  JP: "Japan",
  KE: "Kenya",
  KG: "Kyrgyzstan",
  KH: "Cambodia",
  KI: "Kiribati",
  KM: "Comoros",
  KN: "St. Kitts & Nevis",
  KP: "North Korea",
  KR: "South Korea",
  KW: "Kuwait",
  KY: "Cayman Islands",
  KZ: "Kazakhstan",
  LA: "Laos",
  LB: "Lebanon",
  LC: "St. Lucia",
  LI: "Liechtenstein",
  LK: "Sri Lanka",
  LR: "Liberia",
  LS: "Lesotho",
  LT: "Lithuania",
  LU: "Luxembourg",
  LV: "Latvia",
  LY: "Libya",
  MA: "Morocco",
  MC: "Monaco",
  MD: "Moldova",
  ME: "Montenegro",
  MF: "St. Martin",
  MG: "Madagascar",
  MH: "Marshall Islands",
  MK: "North Macedonia",
  ML: "Mali",
  MM: "Myanmar (Burma)",
  MN: "Mongolia",
  MO: "Macao SAR China",
  MP: "Northern Mariana Islands",
  MQ: "Martinique",
  MR: "Mauritania",
  MS: "Montserrat",
  MT: "Malta",
  MU: "Mauritius",
  MV: "Maldives",
  MW: "Malawi",
  MX: "Mexico",
  MY: "Malaysia",
  MZ: "Mozambique",
  NA: "Namibia",
  NC: "New Caledonia",
  NE: "Niger",
  NF: "Norfolk Island",
  NG: "Nigeria",
  NI: "Nicaragua",
  NL: "Netherlands",
  NO: "Norway",
  NP: "Nepal",
  NR: "Nauru",
  NU: "Niue",
  NZ: "New Zealand",
  OM: "Oman",
  PA: "Panama",
  PE: "Peru",
  PF: "French Polynesia",
  PG: "Papua New Guinea",
  PH: "Philippines",
  PK: "Pakistan",
  PL: "Poland",
  PM: "St. Pierre & Miquelon",
  PN: "Pitcairn Islands",
  PR: "Puerto Rico",
  PS: "Palestinian Territories",
  PT: "Portugal",
  PW: "Palau",
  PY: "Paraguay",
  QA: "Qatar",
  RE: "Réunion",
  RO: "Romania",
  RS: "Serbia",
  RU: "Russia",
  RW: "Rwanda",
  SA: "Saudi Arabia",
  SB: "Solomon Islands",
  SC: "Seychelles",
  SD: "Sudan",
  SE: "Sweden",
  SG: "Singapore",
  SH: "St. Helena",
  SI: "Slovenia",
  SJ: "Svalbard & Jan Mayen",
  SK: "Slovakia",
  SL: "Sierra Leone",
  SM: "San Marino",
  SN: "Senegal",
  SO: "Somalia",
  SR: "Suriname",
  SS: "South Sudan",
  ST: "São Tomé & Príncipe",
  SV: "El Salvador",
  SX: "Sint Maarten",
  SY: "Syria",
  SZ: "Eswatini",
  TA: "Tristan da Cunha",
  TC: "Turks & Caicos Islands",
  TD: "Chad",
  TF: "French Southern Territories",
  TG: "Togo",
  TH: "Thailand",
  TJ: "Tajikistan",
  TK: "Tokelau",
  TL: "Timor-Leste",
  TM: "Turkmenistan",
  TN: "Tunisia",
  TO: "Tonga",
  TR: "Türkiye",
  TT: "Trinidad & Tobago",
  TV: "Tuvalu",
  TW: "Taiwan",
  TZ: "Tanzania",
  UA: "Ukraine",
  UG: "Uganda",
  UM: "U.S. Outlying Islands",
  US: "United States",
  UY: "Uruguay",
  UZ: "Uzbekistan",
  VA: "Vatican City",
  VC: "St. Vincent & Grenadines",
  VE: "Venezuela",
  VG: "British Virgin Islands",
  VI: "U.S. Virgin Islands",
  VN: "Vietnam",
  VU: "Vanuatu",
  WF: "Wallis & Futuna",
  WS: "Samoa",
  XK: "Kosovo",
  YE: "Yemen",
  YT: "Mayotte",
  ZA: "South Africa",
  ZM: "Zambia",
  ZW: "Zimbabwe",
  ZZ: "Unknown Region"
} as const;

/**
 * CLDR territory code to English display-name literal pairs.
 *
 * **Example** (Find a territory code and name pair)
 *
 * ```ts
 * import { TerritoryDataCodeNamePairs } from "@beep/data/generated/cldr-territories"
 *
 * const sample = TerritoryDataCodeNamePairs.find(([code]) => code === "AC")
 * console.assert(sample?.[1] === "Ascension Island")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TerritoryDataCodeNamePairs = [
  [
    "AC",
    "Ascension Island"
  ],
  [
    "AD",
    "Andorra"
  ],
  [
    "AE",
    "United Arab Emirates"
  ],
  [
    "AF",
    "Afghanistan"
  ],
  [
    "AG",
    "Antigua & Barbuda"
  ],
  [
    "AI",
    "Anguilla"
  ],
  [
    "AL",
    "Albania"
  ],
  [
    "AM",
    "Armenia"
  ],
  [
    "AO",
    "Angola"
  ],
  [
    "AQ",
    "Antarctica"
  ],
  [
    "AR",
    "Argentina"
  ],
  [
    "AS",
    "American Samoa"
  ],
  [
    "AT",
    "Austria"
  ],
  [
    "AU",
    "Australia"
  ],
  [
    "AW",
    "Aruba"
  ],
  [
    "AX",
    "Åland Islands"
  ],
  [
    "AZ",
    "Azerbaijan"
  ],
  [
    "BA",
    "Bosnia & Herzegovina"
  ],
  [
    "BB",
    "Barbados"
  ],
  [
    "BD",
    "Bangladesh"
  ],
  [
    "BE",
    "Belgium"
  ],
  [
    "BF",
    "Burkina Faso"
  ],
  [
    "BG",
    "Bulgaria"
  ],
  [
    "BH",
    "Bahrain"
  ],
  [
    "BI",
    "Burundi"
  ],
  [
    "BJ",
    "Benin"
  ],
  [
    "BL",
    "St. Barthélemy"
  ],
  [
    "BM",
    "Bermuda"
  ],
  [
    "BN",
    "Brunei"
  ],
  [
    "BO",
    "Bolivia"
  ],
  [
    "BQ",
    "Caribbean Netherlands"
  ],
  [
    "BR",
    "Brazil"
  ],
  [
    "BS",
    "Bahamas"
  ],
  [
    "BT",
    "Bhutan"
  ],
  [
    "BV",
    "Bouvet Island"
  ],
  [
    "BW",
    "Botswana"
  ],
  [
    "BY",
    "Belarus"
  ],
  [
    "BZ",
    "Belize"
  ],
  [
    "CA",
    "Canada"
  ],
  [
    "CC",
    "Cocos (Keeling) Islands"
  ],
  [
    "CD",
    "Congo - Kinshasa"
  ],
  [
    "CF",
    "Central African Republic"
  ],
  [
    "CG",
    "Congo - Brazzaville"
  ],
  [
    "CH",
    "Switzerland"
  ],
  [
    "CI",
    "Côte d’Ivoire"
  ],
  [
    "CK",
    "Cook Islands"
  ],
  [
    "CL",
    "Chile"
  ],
  [
    "CM",
    "Cameroon"
  ],
  [
    "CN",
    "China"
  ],
  [
    "CO",
    "Colombia"
  ],
  [
    "CP",
    "Clipperton Island"
  ],
  [
    "CQ",
    "Sark"
  ],
  [
    "CR",
    "Costa Rica"
  ],
  [
    "CU",
    "Cuba"
  ],
  [
    "CV",
    "Cape Verde"
  ],
  [
    "CW",
    "Curaçao"
  ],
  [
    "CX",
    "Christmas Island"
  ],
  [
    "CY",
    "Cyprus"
  ],
  [
    "CZ",
    "Czechia"
  ],
  [
    "DE",
    "Germany"
  ],
  [
    "DG",
    "Diego Garcia"
  ],
  [
    "DJ",
    "Djibouti"
  ],
  [
    "DK",
    "Denmark"
  ],
  [
    "DM",
    "Dominica"
  ],
  [
    "DO",
    "Dominican Republic"
  ],
  [
    "DZ",
    "Algeria"
  ],
  [
    "EA",
    "Ceuta & Melilla"
  ],
  [
    "EC",
    "Ecuador"
  ],
  [
    "EE",
    "Estonia"
  ],
  [
    "EG",
    "Egypt"
  ],
  [
    "EH",
    "Western Sahara"
  ],
  [
    "ER",
    "Eritrea"
  ],
  [
    "ES",
    "Spain"
  ],
  [
    "ET",
    "Ethiopia"
  ],
  [
    "FI",
    "Finland"
  ],
  [
    "FJ",
    "Fiji"
  ],
  [
    "FK",
    "Falkland Islands"
  ],
  [
    "FM",
    "Micronesia"
  ],
  [
    "FO",
    "Faroe Islands"
  ],
  [
    "FR",
    "France"
  ],
  [
    "GA",
    "Gabon"
  ],
  [
    "GB",
    "United Kingdom"
  ],
  [
    "GD",
    "Grenada"
  ],
  [
    "GE",
    "Georgia"
  ],
  [
    "GF",
    "French Guiana"
  ],
  [
    "GG",
    "Guernsey"
  ],
  [
    "GH",
    "Ghana"
  ],
  [
    "GI",
    "Gibraltar"
  ],
  [
    "GL",
    "Greenland"
  ],
  [
    "GM",
    "Gambia"
  ],
  [
    "GN",
    "Guinea"
  ],
  [
    "GP",
    "Guadeloupe"
  ],
  [
    "GQ",
    "Equatorial Guinea"
  ],
  [
    "GR",
    "Greece"
  ],
  [
    "GS",
    "South Georgia & South Sandwich Islands"
  ],
  [
    "GT",
    "Guatemala"
  ],
  [
    "GU",
    "Guam"
  ],
  [
    "GW",
    "Guinea-Bissau"
  ],
  [
    "GY",
    "Guyana"
  ],
  [
    "HK",
    "Hong Kong SAR China"
  ],
  [
    "HM",
    "Heard & McDonald Islands"
  ],
  [
    "HN",
    "Honduras"
  ],
  [
    "HR",
    "Croatia"
  ],
  [
    "HT",
    "Haiti"
  ],
  [
    "HU",
    "Hungary"
  ],
  [
    "IC",
    "Canary Islands"
  ],
  [
    "ID",
    "Indonesia"
  ],
  [
    "IE",
    "Ireland"
  ],
  [
    "IL",
    "Israel"
  ],
  [
    "IM",
    "Isle of Man"
  ],
  [
    "IN",
    "India"
  ],
  [
    "IO",
    "British Indian Ocean Territory"
  ],
  [
    "IQ",
    "Iraq"
  ],
  [
    "IR",
    "Iran"
  ],
  [
    "IS",
    "Iceland"
  ],
  [
    "IT",
    "Italy"
  ],
  [
    "JE",
    "Jersey"
  ],
  [
    "JM",
    "Jamaica"
  ],
  [
    "JO",
    "Jordan"
  ],
  [
    "JP",
    "Japan"
  ],
  [
    "KE",
    "Kenya"
  ],
  [
    "KG",
    "Kyrgyzstan"
  ],
  [
    "KH",
    "Cambodia"
  ],
  [
    "KI",
    "Kiribati"
  ],
  [
    "KM",
    "Comoros"
  ],
  [
    "KN",
    "St. Kitts & Nevis"
  ],
  [
    "KP",
    "North Korea"
  ],
  [
    "KR",
    "South Korea"
  ],
  [
    "KW",
    "Kuwait"
  ],
  [
    "KY",
    "Cayman Islands"
  ],
  [
    "KZ",
    "Kazakhstan"
  ],
  [
    "LA",
    "Laos"
  ],
  [
    "LB",
    "Lebanon"
  ],
  [
    "LC",
    "St. Lucia"
  ],
  [
    "LI",
    "Liechtenstein"
  ],
  [
    "LK",
    "Sri Lanka"
  ],
  [
    "LR",
    "Liberia"
  ],
  [
    "LS",
    "Lesotho"
  ],
  [
    "LT",
    "Lithuania"
  ],
  [
    "LU",
    "Luxembourg"
  ],
  [
    "LV",
    "Latvia"
  ],
  [
    "LY",
    "Libya"
  ],
  [
    "MA",
    "Morocco"
  ],
  [
    "MC",
    "Monaco"
  ],
  [
    "MD",
    "Moldova"
  ],
  [
    "ME",
    "Montenegro"
  ],
  [
    "MF",
    "St. Martin"
  ],
  [
    "MG",
    "Madagascar"
  ],
  [
    "MH",
    "Marshall Islands"
  ],
  [
    "MK",
    "North Macedonia"
  ],
  [
    "ML",
    "Mali"
  ],
  [
    "MM",
    "Myanmar (Burma)"
  ],
  [
    "MN",
    "Mongolia"
  ],
  [
    "MO",
    "Macao SAR China"
  ],
  [
    "MP",
    "Northern Mariana Islands"
  ],
  [
    "MQ",
    "Martinique"
  ],
  [
    "MR",
    "Mauritania"
  ],
  [
    "MS",
    "Montserrat"
  ],
  [
    "MT",
    "Malta"
  ],
  [
    "MU",
    "Mauritius"
  ],
  [
    "MV",
    "Maldives"
  ],
  [
    "MW",
    "Malawi"
  ],
  [
    "MX",
    "Mexico"
  ],
  [
    "MY",
    "Malaysia"
  ],
  [
    "MZ",
    "Mozambique"
  ],
  [
    "NA",
    "Namibia"
  ],
  [
    "NC",
    "New Caledonia"
  ],
  [
    "NE",
    "Niger"
  ],
  [
    "NF",
    "Norfolk Island"
  ],
  [
    "NG",
    "Nigeria"
  ],
  [
    "NI",
    "Nicaragua"
  ],
  [
    "NL",
    "Netherlands"
  ],
  [
    "NO",
    "Norway"
  ],
  [
    "NP",
    "Nepal"
  ],
  [
    "NR",
    "Nauru"
  ],
  [
    "NU",
    "Niue"
  ],
  [
    "NZ",
    "New Zealand"
  ],
  [
    "OM",
    "Oman"
  ],
  [
    "PA",
    "Panama"
  ],
  [
    "PE",
    "Peru"
  ],
  [
    "PF",
    "French Polynesia"
  ],
  [
    "PG",
    "Papua New Guinea"
  ],
  [
    "PH",
    "Philippines"
  ],
  [
    "PK",
    "Pakistan"
  ],
  [
    "PL",
    "Poland"
  ],
  [
    "PM",
    "St. Pierre & Miquelon"
  ],
  [
    "PN",
    "Pitcairn Islands"
  ],
  [
    "PR",
    "Puerto Rico"
  ],
  [
    "PS",
    "Palestinian Territories"
  ],
  [
    "PT",
    "Portugal"
  ],
  [
    "PW",
    "Palau"
  ],
  [
    "PY",
    "Paraguay"
  ],
  [
    "QA",
    "Qatar"
  ],
  [
    "RE",
    "Réunion"
  ],
  [
    "RO",
    "Romania"
  ],
  [
    "RS",
    "Serbia"
  ],
  [
    "RU",
    "Russia"
  ],
  [
    "RW",
    "Rwanda"
  ],
  [
    "SA",
    "Saudi Arabia"
  ],
  [
    "SB",
    "Solomon Islands"
  ],
  [
    "SC",
    "Seychelles"
  ],
  [
    "SD",
    "Sudan"
  ],
  [
    "SE",
    "Sweden"
  ],
  [
    "SG",
    "Singapore"
  ],
  [
    "SH",
    "St. Helena"
  ],
  [
    "SI",
    "Slovenia"
  ],
  [
    "SJ",
    "Svalbard & Jan Mayen"
  ],
  [
    "SK",
    "Slovakia"
  ],
  [
    "SL",
    "Sierra Leone"
  ],
  [
    "SM",
    "San Marino"
  ],
  [
    "SN",
    "Senegal"
  ],
  [
    "SO",
    "Somalia"
  ],
  [
    "SR",
    "Suriname"
  ],
  [
    "SS",
    "South Sudan"
  ],
  [
    "ST",
    "São Tomé & Príncipe"
  ],
  [
    "SV",
    "El Salvador"
  ],
  [
    "SX",
    "Sint Maarten"
  ],
  [
    "SY",
    "Syria"
  ],
  [
    "SZ",
    "Eswatini"
  ],
  [
    "TA",
    "Tristan da Cunha"
  ],
  [
    "TC",
    "Turks & Caicos Islands"
  ],
  [
    "TD",
    "Chad"
  ],
  [
    "TF",
    "French Southern Territories"
  ],
  [
    "TG",
    "Togo"
  ],
  [
    "TH",
    "Thailand"
  ],
  [
    "TJ",
    "Tajikistan"
  ],
  [
    "TK",
    "Tokelau"
  ],
  [
    "TL",
    "Timor-Leste"
  ],
  [
    "TM",
    "Turkmenistan"
  ],
  [
    "TN",
    "Tunisia"
  ],
  [
    "TO",
    "Tonga"
  ],
  [
    "TR",
    "Türkiye"
  ],
  [
    "TT",
    "Trinidad & Tobago"
  ],
  [
    "TV",
    "Tuvalu"
  ],
  [
    "TW",
    "Taiwan"
  ],
  [
    "TZ",
    "Tanzania"
  ],
  [
    "UA",
    "Ukraine"
  ],
  [
    "UG",
    "Uganda"
  ],
  [
    "UM",
    "U.S. Outlying Islands"
  ],
  [
    "US",
    "United States"
  ],
  [
    "UY",
    "Uruguay"
  ],
  [
    "UZ",
    "Uzbekistan"
  ],
  [
    "VA",
    "Vatican City"
  ],
  [
    "VC",
    "St. Vincent & Grenadines"
  ],
  [
    "VE",
    "Venezuela"
  ],
  [
    "VG",
    "British Virgin Islands"
  ],
  [
    "VI",
    "U.S. Virgin Islands"
  ],
  [
    "VN",
    "Vietnam"
  ],
  [
    "VU",
    "Vanuatu"
  ],
  [
    "WF",
    "Wallis & Futuna"
  ],
  [
    "WS",
    "Samoa"
  ],
  [
    "XK",
    "Kosovo"
  ],
  [
    "YE",
    "Yemen"
  ],
  [
    "YT",
    "Mayotte"
  ],
  [
    "ZA",
    "South Africa"
  ],
  [
    "ZM",
    "Zambia"
  ],
  [
    "ZW",
    "Zimbabwe"
  ],
  [
    "ZZ",
    "Unknown Region"
  ]
] as const;

/**
 * Normalized CLDR continent entries.
 *
 * **Example** (Find a continent entry by code)
 *
 * ```ts
 * import { ContinentDataValues } from "@beep/data/generated/cldr-territories"
 *
 * const sample = ContinentDataValues.find((entry) => entry.code === "002")
 * console.assert(sample?.name === "Africa")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ContinentDataValues = [
  {
    code: "002",
    name: "Africa"
  },
  {
    code: "009",
    name: "Oceania"
  },
  {
    code: "019",
    name: "Americas"
  },
  {
    code: "142",
    name: "Asia"
  },
  {
    code: "150",
    name: "Europe"
  }
] as const;

/**
 * Normalized CLDR continent entries keyed by CLDR region code.
 *
 * **Example** (Look up a continent entry by region code)
 *
 * ```ts
 * import { ContinentDataByCode } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(ContinentDataByCode["002"].name === "Africa")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ContinentDataByCode = {
  "142": {
    code: "142",
    name: "Asia"
  },
  "150": {
    code: "150",
    name: "Europe"
  },
  "002": {
    code: "002",
    name: "Africa"
  },
  "009": {
    code: "009",
    name: "Oceania"
  },
  "019": {
    code: "019",
    name: "Americas"
  }
} as const;

/**
 * CLDR continent code literals.
 *
 * **Example** (Check a continent code literal)
 *
 * ```ts
 * import { ContinentCodeValues } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(ContinentCodeValues.includes("002"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ContinentCodeValues = [
  "002",
  "009",
  "019",
  "142",
  "150"
] as const;

/**
 * CLDR continent names keyed by CLDR region code.
 *
 * **Example** (Look up a continent name by region code)
 *
 * ```ts
 * import { ContinentDataNameByCode } from "@beep/data/generated/cldr-territories"
 *
 * console.assert(ContinentDataNameByCode["002"] === "Africa")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ContinentDataNameByCode = {
  "142": "Asia",
  "150": "Europe",
  "002": "Africa",
  "009": "Oceania",
  "019": "Americas"
} as const;

/**
 * CLDR continent code to English display-name literal pairs.
 *
 * **Example** (Find a continent code and name pair)
 *
 * ```ts
 * import { ContinentDataCodeNamePairs } from "@beep/data/generated/cldr-territories"
 *
 * const sample = ContinentDataCodeNamePairs.find(([code]) => code === "002")
 * console.assert(sample?.[1] === "Africa")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ContinentDataCodeNamePairs = [
  [
    "002",
    "Africa"
  ],
  [
    "009",
    "Oceania"
  ],
  [
    "019",
    "Americas"
  ],
  [
    "142",
    "Asia"
  ],
  [
    "150",
    "Europe"
  ]
] as const;
