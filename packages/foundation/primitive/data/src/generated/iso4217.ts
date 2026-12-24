/**
 * Generated ISO 4217 currency data.
 *
 * Source: https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
 * Published: 2026-01-01
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Stable source metadata for the official ISO 4217 List One feed.
 *
 * **Example** (Read the ISO 4217 feed metadata)
 *
 * ```ts
 * import { CurrencyCodeDataMetadata } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataMetadata.published === "2026-01-01")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataMetadata = {
  sourceUrl: "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml",
  published: "2026-01-01",
  sha256: "838dfb991648cf36df939edd5fe3811737962b75a32252847d239cedd1e291c9"
} as const;

/**
 * Published date reported by the official ISO 4217 List One feed.
 *
 * **Example** (Read the ISO 4217 published date)
 *
 * ```ts
 * import { CurrencyCodeDataPublished } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataPublished === "2026-01-01")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataPublished = "2026-01-01" as const;

/**
 * Official source URL for the ISO 4217 List One feed.
 *
 * **Example** (Read the ISO 4217 source URL)
 *
 * ```ts
 * import { CurrencyCodeDataSourceUrl } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataSourceUrl.includes("list-one.xml"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataSourceUrl = "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml" as const;

/**
 * SHA-256 digest of the official source payload used for this generated module.
 *
 * **Example** (Read the ISO 4217 source digest)
 *
 * ```ts
 * import { CurrencyCodeDataSourceSha256 } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataSourceSha256.length === 64)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataSourceSha256 = "838dfb991648cf36df939edd5fe3811737962b75a32252847d239cedd1e291c9" as const;

/**
 * Normalized ISO 4217 currency entries emitted from the official feed.
 *
 * **Example** (Find a currency entry by code)
 *
 * ```ts
 * import { CurrencyCodeDataValues } from "@beep/data/generated/iso4217"
 *
 * const sample = CurrencyCodeDataValues.find((entry) => entry.code === "USD")
 * console.assert(sample?.currency === "US Dollar")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataValues = [
  {
    code: "AED",
    number: "784",
    digits: 2,
    currency: "UAE Dirham",
    countries: [
      "United Arab Emirates (The)"
    ]
  },
  {
    code: "AFN",
    number: "971",
    digits: 2,
    currency: "Afghani",
    countries: [
      "Afghanistan"
    ]
  },
  {
    code: "ALL",
    number: "008",
    digits: 2,
    currency: "Lek",
    countries: [
      "Albania"
    ]
  },
  {
    code: "AMD",
    number: "051",
    digits: 2,
    currency: "Armenian Dram",
    countries: [
      "Armenia"
    ]
  },
  {
    code: "AOA",
    number: "973",
    digits: 2,
    currency: "Kwanza",
    countries: [
      "Angola"
    ]
  },
  {
    code: "ARS",
    number: "032",
    digits: 2,
    currency: "Argentine Peso",
    countries: [
      "Argentina"
    ]
  },
  {
    code: "AUD",
    number: "036",
    digits: 2,
    currency: "Australian Dollar",
    countries: [
      "Australia",
      "Christmas Island",
      "Cocos (Keeling) Islands (The)",
      "Heard Island And Mcdonald Islands",
      "Kiribati",
      "Nauru",
      "Norfolk Island",
      "Tuvalu"
    ]
  },
  {
    code: "AWG",
    number: "533",
    digits: 2,
    currency: "Aruban Florin",
    countries: [
      "Aruba"
    ]
  },
  {
    code: "AZN",
    number: "944",
    digits: 2,
    currency: "Azerbaijan Manat",
    countries: [
      "Azerbaijan"
    ]
  },
  {
    code: "BAM",
    number: "977",
    digits: 2,
    currency: "Convertible Mark",
    countries: [
      "Bosnia And Herzegovina"
    ]
  },
  {
    code: "BBD",
    number: "052",
    digits: 2,
    currency: "Barbados Dollar",
    countries: [
      "Barbados"
    ]
  },
  {
    code: "BDT",
    number: "050",
    digits: 2,
    currency: "Taka",
    countries: [
      "Bangladesh"
    ]
  },
  {
    code: "BHD",
    number: "048",
    digits: 3,
    currency: "Bahraini Dinar",
    countries: [
      "Bahrain"
    ]
  },
  {
    code: "BIF",
    number: "108",
    digits: 0,
    currency: "Burundi Franc",
    countries: [
      "Burundi"
    ]
  },
  {
    code: "BMD",
    number: "060",
    digits: 2,
    currency: "Bermudian Dollar",
    countries: [
      "Bermuda"
    ]
  },
  {
    code: "BND",
    number: "096",
    digits: 2,
    currency: "Brunei Dollar",
    countries: [
      "Brunei Darussalam"
    ]
  },
  {
    code: "BOB",
    number: "068",
    digits: 2,
    currency: "Boliviano",
    countries: [
      "Bolivia (Plurinational State Of)"
    ]
  },
  {
    code: "BOV",
    number: "984",
    digits: 2,
    currency: "Mvdol",
    countries: [
      "Bolivia (Plurinational State Of)"
    ]
  },
  {
    code: "BRL",
    number: "986",
    digits: 2,
    currency: "Brazilian Real",
    countries: [
      "Brazil"
    ]
  },
  {
    code: "BSD",
    number: "044",
    digits: 2,
    currency: "Bahamian Dollar",
    countries: [
      "Bahamas (The)"
    ]
  },
  {
    code: "BTN",
    number: "064",
    digits: 2,
    currency: "Ngultrum",
    countries: [
      "Bhutan"
    ]
  },
  {
    code: "BWP",
    number: "072",
    digits: 2,
    currency: "Pula",
    countries: [
      "Botswana"
    ]
  },
  {
    code: "BYN",
    number: "933",
    digits: 2,
    currency: "Belarusian Ruble",
    countries: [
      "Belarus"
    ]
  },
  {
    code: "BZD",
    number: "084",
    digits: 2,
    currency: "Belize Dollar",
    countries: [
      "Belize"
    ]
  },
  {
    code: "CAD",
    number: "124",
    digits: 2,
    currency: "Canadian Dollar",
    countries: [
      "Canada"
    ]
  },
  {
    code: "CDF",
    number: "976",
    digits: 2,
    currency: "Congolese Franc",
    countries: [
      "Congo (The Democratic Republic Of The)"
    ]
  },
  {
    code: "CHE",
    number: "947",
    digits: 2,
    currency: "WIR Euro",
    countries: [
      "Switzerland"
    ]
  },
  {
    code: "CHF",
    number: "756",
    digits: 2,
    currency: "Swiss Franc",
    countries: [
      "Liechtenstein",
      "Switzerland"
    ]
  },
  {
    code: "CHW",
    number: "948",
    digits: 2,
    currency: "WIR Franc",
    countries: [
      "Switzerland"
    ]
  },
  {
    code: "CLF",
    number: "990",
    digits: 4,
    currency: "Unidad de Fomento",
    countries: [
      "Chile"
    ]
  },
  {
    code: "CLP",
    number: "152",
    digits: 0,
    currency: "Chilean Peso",
    countries: [
      "Chile"
    ]
  },
  {
    code: "CNY",
    number: "156",
    digits: 2,
    currency: "Yuan Renminbi",
    countries: [
      "China"
    ]
  },
  {
    code: "COP",
    number: "170",
    digits: 2,
    currency: "Colombian Peso",
    countries: [
      "Colombia"
    ]
  },
  {
    code: "COU",
    number: "970",
    digits: 2,
    currency: "Unidad de Valor Real",
    countries: [
      "Colombia"
    ]
  },
  {
    code: "CRC",
    number: "188",
    digits: 2,
    currency: "Costa Rican Colon",
    countries: [
      "Costa Rica"
    ]
  },
  {
    code: "CUP",
    number: "192",
    digits: 2,
    currency: "Cuban Peso",
    countries: [
      "Cuba"
    ]
  },
  {
    code: "CVE",
    number: "132",
    digits: 2,
    currency: "Cabo Verde Escudo",
    countries: [
      "Cabo Verde"
    ]
  },
  {
    code: "CZK",
    number: "203",
    digits: 2,
    currency: "Czech Koruna",
    countries: [
      "Czechia"
    ]
  },
  {
    code: "DJF",
    number: "262",
    digits: 0,
    currency: "Djibouti Franc",
    countries: [
      "Djibouti"
    ]
  },
  {
    code: "DKK",
    number: "208",
    digits: 2,
    currency: "Danish Krone",
    countries: [
      "Denmark",
      "Faroe Islands (The)",
      "Greenland"
    ]
  },
  {
    code: "DOP",
    number: "214",
    digits: 2,
    currency: "Dominican Peso",
    countries: [
      "Dominican Republic (The)"
    ]
  },
  {
    code: "DZD",
    number: "012",
    digits: 2,
    currency: "Algerian Dinar",
    countries: [
      "Algeria"
    ]
  },
  {
    code: "EGP",
    number: "818",
    digits: 2,
    currency: "Egyptian Pound",
    countries: [
      "Egypt"
    ]
  },
  {
    code: "ERN",
    number: "232",
    digits: 2,
    currency: "Nakfa",
    countries: [
      "Eritrea"
    ]
  },
  {
    code: "ETB",
    number: "230",
    digits: 2,
    currency: "Ethiopian Birr",
    countries: [
      "Ethiopia"
    ]
  },
  {
    code: "EUR",
    number: "978",
    digits: 2,
    currency: "Euro",
    countries: [
      "Andorra",
      "Austria",
      "Belgium",
      "Bulgaria",
      "Croatia",
      "Cyprus",
      "Estonia",
      "European Union",
      "Finland",
      "France",
      "French Guiana",
      "French Southern Territories (The)",
      "Germany",
      "Greece",
      "Guadeloupe",
      "Holy See (The)",
      "Ireland",
      "Italy",
      "Latvia",
      "Lithuania",
      "Luxembourg",
      "Malta",
      "Martinique",
      "Mayotte",
      "Monaco",
      "Montenegro",
      "Netherlands (The)",
      "Portugal",
      "Réunion",
      "Saint Barthélemy",
      "Saint Martin (French Part)",
      "Saint Pierre And Miquelon",
      "San Marino",
      "Slovakia",
      "Slovenia",
      "Spain",
      "Åland Islands"
    ]
  },
  {
    code: "FJD",
    number: "242",
    digits: 2,
    currency: "Fiji Dollar",
    countries: [
      "Fiji"
    ]
  },
  {
    code: "FKP",
    number: "238",
    digits: 2,
    currency: "Falkland Islands Pound",
    countries: [
      "Falkland Islands (The) [malvinas]"
    ]
  },
  {
    code: "GBP",
    number: "826",
    digits: 2,
    currency: "Pound Sterling",
    countries: [
      "Guernsey",
      "Isle Of Man",
      "Jersey",
      "United Kingdom Of Great Britain And Northern Ireland (The)"
    ]
  },
  {
    code: "GEL",
    number: "981",
    digits: 2,
    currency: "Lari",
    countries: [
      "Georgia"
    ]
  },
  {
    code: "GHS",
    number: "936",
    digits: 2,
    currency: "Ghana Cedi",
    countries: [
      "Ghana"
    ]
  },
  {
    code: "GIP",
    number: "292",
    digits: 2,
    currency: "Gibraltar Pound",
    countries: [
      "Gibraltar"
    ]
  },
  {
    code: "GMD",
    number: "270",
    digits: 2,
    currency: "Dalasi",
    countries: [
      "Gambia (The)"
    ]
  },
  {
    code: "GNF",
    number: "324",
    digits: 0,
    currency: "Guinean Franc",
    countries: [
      "Guinea"
    ]
  },
  {
    code: "GTQ",
    number: "320",
    digits: 2,
    currency: "Quetzal",
    countries: [
      "Guatemala"
    ]
  },
  {
    code: "GYD",
    number: "328",
    digits: 2,
    currency: "Guyana Dollar",
    countries: [
      "Guyana"
    ]
  },
  {
    code: "HKD",
    number: "344",
    digits: 2,
    currency: "Hong Kong Dollar",
    countries: [
      "Hong Kong"
    ]
  },
  {
    code: "HNL",
    number: "340",
    digits: 2,
    currency: "Lempira",
    countries: [
      "Honduras"
    ]
  },
  {
    code: "HTG",
    number: "332",
    digits: 2,
    currency: "Gourde",
    countries: [
      "Haiti"
    ]
  },
  {
    code: "HUF",
    number: "348",
    digits: 2,
    currency: "Forint",
    countries: [
      "Hungary"
    ]
  },
  {
    code: "IDR",
    number: "360",
    digits: 2,
    currency: "Rupiah",
    countries: [
      "Indonesia"
    ]
  },
  {
    code: "ILS",
    number: "376",
    digits: 2,
    currency: "New Israeli Sheqel",
    countries: [
      "Israel"
    ]
  },
  {
    code: "INR",
    number: "356",
    digits: 2,
    currency: "Indian Rupee",
    countries: [
      "Bhutan",
      "India"
    ]
  },
  {
    code: "IQD",
    number: "368",
    digits: 3,
    currency: "Iraqi Dinar",
    countries: [
      "Iraq"
    ]
  },
  {
    code: "IRR",
    number: "364",
    digits: 2,
    currency: "Iranian Rial",
    countries: [
      "Iran (Islamic Republic Of)"
    ]
  },
  {
    code: "ISK",
    number: "352",
    digits: 0,
    currency: "Iceland Krona",
    countries: [
      "Iceland"
    ]
  },
  {
    code: "JMD",
    number: "388",
    digits: 2,
    currency: "Jamaican Dollar",
    countries: [
      "Jamaica"
    ]
  },
  {
    code: "JOD",
    number: "400",
    digits: 3,
    currency: "Jordanian Dinar",
    countries: [
      "Jordan"
    ]
  },
  {
    code: "JPY",
    number: "392",
    digits: 0,
    currency: "Yen",
    countries: [
      "Japan"
    ]
  },
  {
    code: "KES",
    number: "404",
    digits: 2,
    currency: "Kenyan Shilling",
    countries: [
      "Kenya"
    ]
  },
  {
    code: "KGS",
    number: "417",
    digits: 2,
    currency: "Som",
    countries: [
      "Kyrgyzstan"
    ]
  },
  {
    code: "KHR",
    number: "116",
    digits: 2,
    currency: "Riel",
    countries: [
      "Cambodia"
    ]
  },
  {
    code: "KMF",
    number: "174",
    digits: 0,
    currency: "Comorian Franc",
    countries: [
      "Comoros (The)"
    ]
  },
  {
    code: "KPW",
    number: "408",
    digits: 2,
    currency: "North Korean Won",
    countries: [
      "Korea (The Democratic People’s Republic Of)"
    ]
  },
  {
    code: "KRW",
    number: "410",
    digits: 0,
    currency: "Won",
    countries: [
      "Korea (The Republic Of)"
    ]
  },
  {
    code: "KWD",
    number: "414",
    digits: 3,
    currency: "Kuwaiti Dinar",
    countries: [
      "Kuwait"
    ]
  },
  {
    code: "KYD",
    number: "136",
    digits: 2,
    currency: "Cayman Islands Dollar",
    countries: [
      "Cayman Islands (The)"
    ]
  },
  {
    code: "KZT",
    number: "398",
    digits: 2,
    currency: "Tenge",
    countries: [
      "Kazakhstan"
    ]
  },
  {
    code: "LAK",
    number: "418",
    digits: 2,
    currency: "Lao Kip",
    countries: [
      "Lao People’s Democratic Republic (The)"
    ]
  },
  {
    code: "LBP",
    number: "422",
    digits: 2,
    currency: "Lebanese Pound",
    countries: [
      "Lebanon"
    ]
  },
  {
    code: "LKR",
    number: "144",
    digits: 2,
    currency: "Sri Lanka Rupee",
    countries: [
      "Sri Lanka"
    ]
  },
  {
    code: "LRD",
    number: "430",
    digits: 2,
    currency: "Liberian Dollar",
    countries: [
      "Liberia"
    ]
  },
  {
    code: "LSL",
    number: "426",
    digits: 2,
    currency: "Loti",
    countries: [
      "Lesotho"
    ]
  },
  {
    code: "LYD",
    number: "434",
    digits: 3,
    currency: "Libyan Dinar",
    countries: [
      "Libya"
    ]
  },
  {
    code: "MAD",
    number: "504",
    digits: 2,
    currency: "Moroccan Dirham",
    countries: [
      "Morocco",
      "Western Sahara"
    ]
  },
  {
    code: "MDL",
    number: "498",
    digits: 2,
    currency: "Moldovan Leu",
    countries: [
      "Moldova (The Republic Of)"
    ]
  },
  {
    code: "MGA",
    number: "969",
    digits: 2,
    currency: "Malagasy Ariary",
    countries: [
      "Madagascar"
    ]
  },
  {
    code: "MKD",
    number: "807",
    digits: 2,
    currency: "Denar",
    countries: [
      "North Macedonia"
    ]
  },
  {
    code: "MMK",
    number: "104",
    digits: 2,
    currency: "Kyat",
    countries: [
      "Myanmar"
    ]
  },
  {
    code: "MNT",
    number: "496",
    digits: 2,
    currency: "Tugrik",
    countries: [
      "Mongolia"
    ]
  },
  {
    code: "MOP",
    number: "446",
    digits: 2,
    currency: "Pataca",
    countries: [
      "Macao"
    ]
  },
  {
    code: "MRU",
    number: "929",
    digits: 2,
    currency: "Ouguiya",
    countries: [
      "Mauritania"
    ]
  },
  {
    code: "MUR",
    number: "480",
    digits: 2,
    currency: "Mauritius Rupee",
    countries: [
      "Mauritius"
    ]
  },
  {
    code: "MVR",
    number: "462",
    digits: 2,
    currency: "Rufiyaa",
    countries: [
      "Maldives"
    ]
  },
  {
    code: "MWK",
    number: "454",
    digits: 2,
    currency: "Malawi Kwacha",
    countries: [
      "Malawi"
    ]
  },
  {
    code: "MXN",
    number: "484",
    digits: 2,
    currency: "Mexican Peso",
    countries: [
      "Mexico"
    ]
  },
  {
    code: "MXV",
    number: "979",
    digits: 2,
    currency: "Mexican Unidad de Inversion (UDI)",
    countries: [
      "Mexico"
    ]
  },
  {
    code: "MYR",
    number: "458",
    digits: 2,
    currency: "Malaysian Ringgit",
    countries: [
      "Malaysia"
    ]
  },
  {
    code: "MZN",
    number: "943",
    digits: 2,
    currency: "Mozambique Metical",
    countries: [
      "Mozambique"
    ]
  },
  {
    code: "NAD",
    number: "516",
    digits: 2,
    currency: "Namibia Dollar",
    countries: [
      "Namibia"
    ]
  },
  {
    code: "NGN",
    number: "566",
    digits: 2,
    currency: "Naira",
    countries: [
      "Nigeria"
    ]
  },
  {
    code: "NIO",
    number: "558",
    digits: 2,
    currency: "Cordoba Oro",
    countries: [
      "Nicaragua"
    ]
  },
  {
    code: "NOK",
    number: "578",
    digits: 2,
    currency: "Norwegian Krone",
    countries: [
      "Bouvet Island",
      "Norway",
      "Svalbard And Jan Mayen"
    ]
  },
  {
    code: "NPR",
    number: "524",
    digits: 2,
    currency: "Nepalese Rupee",
    countries: [
      "Nepal"
    ]
  },
  {
    code: "NZD",
    number: "554",
    digits: 2,
    currency: "New Zealand Dollar",
    countries: [
      "Cook Islands (The)",
      "New Zealand",
      "Niue",
      "Pitcairn",
      "Tokelau"
    ]
  },
  {
    code: "OMR",
    number: "512",
    digits: 3,
    currency: "Rial Omani",
    countries: [
      "Oman"
    ]
  },
  {
    code: "PAB",
    number: "590",
    digits: 2,
    currency: "Balboa",
    countries: [
      "Panama"
    ]
  },
  {
    code: "PEN",
    number: "604",
    digits: 2,
    currency: "Sol",
    countries: [
      "Peru"
    ]
  },
  {
    code: "PGK",
    number: "598",
    digits: 2,
    currency: "Kina",
    countries: [
      "Papua New Guinea"
    ]
  },
  {
    code: "PHP",
    number: "608",
    digits: 2,
    currency: "Philippine Peso",
    countries: [
      "Philippines (The)"
    ]
  },
  {
    code: "PKR",
    number: "586",
    digits: 2,
    currency: "Pakistan Rupee",
    countries: [
      "Pakistan"
    ]
  },
  {
    code: "PLN",
    number: "985",
    digits: 2,
    currency: "Zloty",
    countries: [
      "Poland"
    ]
  },
  {
    code: "PYG",
    number: "600",
    digits: 0,
    currency: "Guarani",
    countries: [
      "Paraguay"
    ]
  },
  {
    code: "QAR",
    number: "634",
    digits: 2,
    currency: "Qatari Rial",
    countries: [
      "Qatar"
    ]
  },
  {
    code: "RON",
    number: "946",
    digits: 2,
    currency: "Romanian Leu",
    countries: [
      "Romania"
    ]
  },
  {
    code: "RSD",
    number: "941",
    digits: 2,
    currency: "Serbian Dinar",
    countries: [
      "Serbia"
    ]
  },
  {
    code: "RUB",
    number: "643",
    digits: 2,
    currency: "Russian Ruble",
    countries: [
      "Russian Federation (The)"
    ]
  },
  {
    code: "RWF",
    number: "646",
    digits: 0,
    currency: "Rwanda Franc",
    countries: [
      "Rwanda"
    ]
  },
  {
    code: "SAR",
    number: "682",
    digits: 2,
    currency: "Saudi Riyal",
    countries: [
      "Saudi Arabia"
    ]
  },
  {
    code: "SBD",
    number: "090",
    digits: 2,
    currency: "Solomon Islands Dollar",
    countries: [
      "Solomon Islands"
    ]
  },
  {
    code: "SCR",
    number: "690",
    digits: 2,
    currency: "Seychelles Rupee",
    countries: [
      "Seychelles"
    ]
  },
  {
    code: "SDG",
    number: "938",
    digits: 2,
    currency: "Sudanese Pound",
    countries: [
      "Sudan (The)"
    ]
  },
  {
    code: "SEK",
    number: "752",
    digits: 2,
    currency: "Swedish Krona",
    countries: [
      "Sweden"
    ]
  },
  {
    code: "SGD",
    number: "702",
    digits: 2,
    currency: "Singapore Dollar",
    countries: [
      "Singapore"
    ]
  },
  {
    code: "SHP",
    number: "654",
    digits: 2,
    currency: "Saint Helena Pound",
    countries: [
      "Saint Helena, Ascension And Tristan Da Cunha"
    ]
  },
  {
    code: "SLE",
    number: "925",
    digits: 2,
    currency: "Leone",
    countries: [
      "Sierra Leone"
    ]
  },
  {
    code: "SOS",
    number: "706",
    digits: 2,
    currency: "Somali Shilling",
    countries: [
      "Somalia"
    ]
  },
  {
    code: "SRD",
    number: "968",
    digits: 2,
    currency: "Surinam Dollar",
    countries: [
      "Suriname"
    ]
  },
  {
    code: "SSP",
    number: "728",
    digits: 2,
    currency: "South Sudanese Pound",
    countries: [
      "South Sudan"
    ]
  },
  {
    code: "STN",
    number: "930",
    digits: 2,
    currency: "Dobra",
    countries: [
      "Sao Tome And Principe"
    ]
  },
  {
    code: "SVC",
    number: "222",
    digits: 2,
    currency: "El Salvador Colon",
    countries: [
      "El Salvador"
    ]
  },
  {
    code: "SYP",
    number: "760",
    digits: 2,
    currency: "Syrian Pound",
    countries: [
      "Syrian Arab Republic"
    ]
  },
  {
    code: "SZL",
    number: "748",
    digits: 2,
    currency: "Lilangeni",
    countries: [
      "Eswatini"
    ]
  },
  {
    code: "THB",
    number: "764",
    digits: 2,
    currency: "Baht",
    countries: [
      "Thailand"
    ]
  },
  {
    code: "TJS",
    number: "972",
    digits: 2,
    currency: "Somoni",
    countries: [
      "Tajikistan"
    ]
  },
  {
    code: "TMT",
    number: "934",
    digits: 2,
    currency: "Turkmenistan New Manat",
    countries: [
      "Turkmenistan"
    ]
  },
  {
    code: "TND",
    number: "788",
    digits: 3,
    currency: "Tunisian Dinar",
    countries: [
      "Tunisia"
    ]
  },
  {
    code: "TOP",
    number: "776",
    digits: 2,
    currency: "Pa’anga",
    countries: [
      "Tonga"
    ]
  },
  {
    code: "TRY",
    number: "949",
    digits: 2,
    currency: "Turkish Lira",
    countries: [
      "Türki̇ye"
    ]
  },
  {
    code: "TTD",
    number: "780",
    digits: 2,
    currency: "Trinidad and Tobago Dollar",
    countries: [
      "Trinidad And Tobago"
    ]
  },
  {
    code: "TWD",
    number: "901",
    digits: 2,
    currency: "New Taiwan Dollar",
    countries: [
      "Taiwan (Province Of China)"
    ]
  },
  {
    code: "TZS",
    number: "834",
    digits: 2,
    currency: "Tanzanian Shilling",
    countries: [
      "Tanzania, United Republic Of"
    ]
  },
  {
    code: "UAH",
    number: "980",
    digits: 2,
    currency: "Hryvnia",
    countries: [
      "Ukraine"
    ]
  },
  {
    code: "UGX",
    number: "800",
    digits: 0,
    currency: "Uganda Shilling",
    countries: [
      "Uganda"
    ]
  },
  {
    code: "USD",
    number: "840",
    digits: 2,
    currency: "US Dollar",
    countries: [
      "American Samoa",
      "Bonaire, Sint Eustatius And Saba",
      "British Indian Ocean Territory (The)",
      "Ecuador",
      "El Salvador",
      "Guam",
      "Haiti",
      "Marshall Islands (The)",
      "Micronesia (Federated States Of)",
      "Northern Mariana Islands (The)",
      "Palau",
      "Panama",
      "Puerto Rico",
      "Timor-Leste",
      "Turks And Caicos Islands (The)",
      "United States Minor Outlying Islands (The)",
      "United States Of America (The)",
      "Virgin Islands (British)",
      "Virgin Islands (U.S.)"
    ]
  },
  {
    code: "USN",
    number: "997",
    digits: 2,
    currency: "US Dollar (Next day)",
    countries: [
      "United States Of America (The)"
    ]
  },
  {
    code: "UYI",
    number: "940",
    digits: 0,
    currency: "Uruguay Peso en Unidades Indexadas (UI)",
    countries: [
      "Uruguay"
    ]
  },
  {
    code: "UYU",
    number: "858",
    digits: 2,
    currency: "Peso Uruguayo",
    countries: [
      "Uruguay"
    ]
  },
  {
    code: "UYW",
    number: "927",
    digits: 4,
    currency: "Unidad Previsional",
    countries: [
      "Uruguay"
    ]
  },
  {
    code: "UZS",
    number: "860",
    digits: 2,
    currency: "Uzbekistan Sum",
    countries: [
      "Uzbekistan"
    ]
  },
  {
    code: "VED",
    number: "926",
    digits: 2,
    currency: "Bolívar Soberano",
    countries: [
      "Venezuela (Bolivarian Republic Of)"
    ]
  },
  {
    code: "VES",
    number: "928",
    digits: 2,
    currency: "Bolívar Soberano",
    countries: [
      "Venezuela (Bolivarian Republic Of)"
    ]
  },
  {
    code: "VND",
    number: "704",
    digits: 0,
    currency: "Dong",
    countries: [
      "Viet Nam"
    ]
  },
  {
    code: "VUV",
    number: "548",
    digits: 0,
    currency: "Vatu",
    countries: [
      "Vanuatu"
    ]
  },
  {
    code: "WST",
    number: "882",
    digits: 2,
    currency: "Tala",
    countries: [
      "Samoa"
    ]
  },
  {
    code: "XAD",
    number: "396",
    digits: 2,
    currency: "Arab Accounting Dinar",
    countries: [
      "Arab Monetary Fund"
    ]
  },
  {
    code: "XAF",
    number: "950",
    digits: 0,
    currency: "CFA Franc BEAC",
    countries: [
      "Cameroon",
      "Central African Republic (The)",
      "Chad",
      "Congo (The)",
      "Equatorial Guinea",
      "Gabon"
    ]
  },
  {
    code: "XAG",
    number: "961",
    digits: 0,
    currency: "Silver",
    countries: [
      "Zz11_Silver"
    ]
  },
  {
    code: "XAU",
    number: "959",
    digits: 0,
    currency: "Gold",
    countries: [
      "Zz08_Gold"
    ]
  },
  {
    code: "XBA",
    number: "955",
    digits: 0,
    currency: "Bond Markets Unit European Composite Unit (EURCO)",
    countries: [
      "Zz01_Bond Markets Unit European_Eurco"
    ]
  },
  {
    code: "XBB",
    number: "956",
    digits: 0,
    currency: "Bond Markets Unit European Monetary Unit (E.M.U.-6)",
    countries: [
      "Zz02_Bond Markets Unit European_Emu-6"
    ]
  },
  {
    code: "XBC",
    number: "957",
    digits: 0,
    currency: "Bond Markets Unit European Unit of Account 9 (E.U.A.-9)",
    countries: [
      "Zz03_Bond Markets Unit European_Eua-9"
    ]
  },
  {
    code: "XBD",
    number: "958",
    digits: 0,
    currency: "Bond Markets Unit European Unit of Account 17 (E.U.A.-17)",
    countries: [
      "Zz04_Bond Markets Unit European_Eua-17"
    ]
  },
  {
    code: "XCD",
    number: "951",
    digits: 2,
    currency: "East Caribbean Dollar",
    countries: [
      "Anguilla",
      "Antigua And Barbuda",
      "Dominica",
      "Grenada",
      "Montserrat",
      "Saint Kitts And Nevis",
      "Saint Lucia",
      "Saint Vincent And The Grenadines"
    ]
  },
  {
    code: "XCG",
    number: "532",
    digits: 2,
    currency: "Caribbean Guilder",
    countries: [
      "Curaçao",
      "Sint Maarten (Dutch Part)"
    ]
  },
  {
    code: "XDR",
    number: "960",
    digits: 0,
    currency: "SDR (Special Drawing Right)",
    countries: [
      "International Monetary Fund (Imf)"
    ]
  },
  {
    code: "XOF",
    number: "952",
    digits: 0,
    currency: "CFA Franc BCEAO",
    countries: [
      "Benin",
      "Burkina Faso",
      "Côte D'Ivoire",
      "Guinea-Bissau",
      "Mali",
      "Niger (The)",
      "Senegal",
      "Togo"
    ]
  },
  {
    code: "XPD",
    number: "964",
    digits: 0,
    currency: "Palladium",
    countries: [
      "Zz09_Palladium"
    ]
  },
  {
    code: "XPF",
    number: "953",
    digits: 0,
    currency: "CFP Franc",
    countries: [
      "French Polynesia",
      "New Caledonia",
      "Wallis And Futuna"
    ]
  },
  {
    code: "XPT",
    number: "962",
    digits: 0,
    currency: "Platinum",
    countries: [
      "Zz10_Platinum"
    ]
  },
  {
    code: "XSU",
    number: "994",
    digits: 0,
    currency: "Sucre",
    countries: [
      "Sistema Unitario De Compensacion Regional De Pagos \"sucre\""
    ]
  },
  {
    code: "XTS",
    number: "963",
    digits: 0,
    currency: "Codes specifically reserved for testing purposes",
    countries: [
      "Zz06_Testing_Code"
    ]
  },
  {
    code: "XUA",
    number: "965",
    digits: 0,
    currency: "ADB Unit of Account",
    countries: [
      "Member Countries Of The African Development Bank Group"
    ]
  },
  {
    code: "XXX",
    number: "999",
    digits: 0,
    currency: "The codes assigned for transactions where no currency is involved",
    countries: [
      "Zz07_No_Currency"
    ]
  },
  {
    code: "YER",
    number: "886",
    digits: 2,
    currency: "Yemeni Rial",
    countries: [
      "Yemen"
    ]
  },
  {
    code: "ZAR",
    number: "710",
    digits: 2,
    currency: "Rand",
    countries: [
      "Lesotho",
      "Namibia",
      "South Africa"
    ]
  },
  {
    code: "ZMW",
    number: "967",
    digits: 2,
    currency: "Zambian Kwacha",
    countries: [
      "Zambia"
    ]
  },
  {
    code: "ZWG",
    number: "924",
    digits: 2,
    currency: "Zimbabwe Gold",
    countries: [
      "Zimbabwe"
    ]
  }
] as const;

/**
 * ISO 4217 currency entries keyed by alphabetic code.
 *
 * **Example** (Look up a currency entry by code)
 *
 * ```ts
 * import { CurrencyCodeDataByCode } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataByCode.USD.digits === 2)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataByCode = {
  AED: {
    code: "AED",
    number: "784",
    digits: 2,
    currency: "UAE Dirham",
    countries: [
      "United Arab Emirates (The)"
    ]
  },
  AFN: {
    code: "AFN",
    number: "971",
    digits: 2,
    currency: "Afghani",
    countries: [
      "Afghanistan"
    ]
  },
  ALL: {
    code: "ALL",
    number: "008",
    digits: 2,
    currency: "Lek",
    countries: [
      "Albania"
    ]
  },
  AMD: {
    code: "AMD",
    number: "051",
    digits: 2,
    currency: "Armenian Dram",
    countries: [
      "Armenia"
    ]
  },
  AOA: {
    code: "AOA",
    number: "973",
    digits: 2,
    currency: "Kwanza",
    countries: [
      "Angola"
    ]
  },
  ARS: {
    code: "ARS",
    number: "032",
    digits: 2,
    currency: "Argentine Peso",
    countries: [
      "Argentina"
    ]
  },
  AUD: {
    code: "AUD",
    number: "036",
    digits: 2,
    currency: "Australian Dollar",
    countries: [
      "Australia",
      "Christmas Island",
      "Cocos (Keeling) Islands (The)",
      "Heard Island And Mcdonald Islands",
      "Kiribati",
      "Nauru",
      "Norfolk Island",
      "Tuvalu"
    ]
  },
  AWG: {
    code: "AWG",
    number: "533",
    digits: 2,
    currency: "Aruban Florin",
    countries: [
      "Aruba"
    ]
  },
  AZN: {
    code: "AZN",
    number: "944",
    digits: 2,
    currency: "Azerbaijan Manat",
    countries: [
      "Azerbaijan"
    ]
  },
  BAM: {
    code: "BAM",
    number: "977",
    digits: 2,
    currency: "Convertible Mark",
    countries: [
      "Bosnia And Herzegovina"
    ]
  },
  BBD: {
    code: "BBD",
    number: "052",
    digits: 2,
    currency: "Barbados Dollar",
    countries: [
      "Barbados"
    ]
  },
  BDT: {
    code: "BDT",
    number: "050",
    digits: 2,
    currency: "Taka",
    countries: [
      "Bangladesh"
    ]
  },
  BHD: {
    code: "BHD",
    number: "048",
    digits: 3,
    currency: "Bahraini Dinar",
    countries: [
      "Bahrain"
    ]
  },
  BIF: {
    code: "BIF",
    number: "108",
    digits: 0,
    currency: "Burundi Franc",
    countries: [
      "Burundi"
    ]
  },
  BMD: {
    code: "BMD",
    number: "060",
    digits: 2,
    currency: "Bermudian Dollar",
    countries: [
      "Bermuda"
    ]
  },
  BND: {
    code: "BND",
    number: "096",
    digits: 2,
    currency: "Brunei Dollar",
    countries: [
      "Brunei Darussalam"
    ]
  },
  BOB: {
    code: "BOB",
    number: "068",
    digits: 2,
    currency: "Boliviano",
    countries: [
      "Bolivia (Plurinational State Of)"
    ]
  },
  BOV: {
    code: "BOV",
    number: "984",
    digits: 2,
    currency: "Mvdol",
    countries: [
      "Bolivia (Plurinational State Of)"
    ]
  },
  BRL: {
    code: "BRL",
    number: "986",
    digits: 2,
    currency: "Brazilian Real",
    countries: [
      "Brazil"
    ]
  },
  BSD: {
    code: "BSD",
    number: "044",
    digits: 2,
    currency: "Bahamian Dollar",
    countries: [
      "Bahamas (The)"
    ]
  },
  BTN: {
    code: "BTN",
    number: "064",
    digits: 2,
    currency: "Ngultrum",
    countries: [
      "Bhutan"
    ]
  },
  BWP: {
    code: "BWP",
    number: "072",
    digits: 2,
    currency: "Pula",
    countries: [
      "Botswana"
    ]
  },
  BYN: {
    code: "BYN",
    number: "933",
    digits: 2,
    currency: "Belarusian Ruble",
    countries: [
      "Belarus"
    ]
  },
  BZD: {
    code: "BZD",
    number: "084",
    digits: 2,
    currency: "Belize Dollar",
    countries: [
      "Belize"
    ]
  },
  CAD: {
    code: "CAD",
    number: "124",
    digits: 2,
    currency: "Canadian Dollar",
    countries: [
      "Canada"
    ]
  },
  CDF: {
    code: "CDF",
    number: "976",
    digits: 2,
    currency: "Congolese Franc",
    countries: [
      "Congo (The Democratic Republic Of The)"
    ]
  },
  CHE: {
    code: "CHE",
    number: "947",
    digits: 2,
    currency: "WIR Euro",
    countries: [
      "Switzerland"
    ]
  },
  CHF: {
    code: "CHF",
    number: "756",
    digits: 2,
    currency: "Swiss Franc",
    countries: [
      "Liechtenstein",
      "Switzerland"
    ]
  },
  CHW: {
    code: "CHW",
    number: "948",
    digits: 2,
    currency: "WIR Franc",
    countries: [
      "Switzerland"
    ]
  },
  CLF: {
    code: "CLF",
    number: "990",
    digits: 4,
    currency: "Unidad de Fomento",
    countries: [
      "Chile"
    ]
  },
  CLP: {
    code: "CLP",
    number: "152",
    digits: 0,
    currency: "Chilean Peso",
    countries: [
      "Chile"
    ]
  },
  CNY: {
    code: "CNY",
    number: "156",
    digits: 2,
    currency: "Yuan Renminbi",
    countries: [
      "China"
    ]
  },
  COP: {
    code: "COP",
    number: "170",
    digits: 2,
    currency: "Colombian Peso",
    countries: [
      "Colombia"
    ]
  },
  COU: {
    code: "COU",
    number: "970",
    digits: 2,
    currency: "Unidad de Valor Real",
    countries: [
      "Colombia"
    ]
  },
  CRC: {
    code: "CRC",
    number: "188",
    digits: 2,
    currency: "Costa Rican Colon",
    countries: [
      "Costa Rica"
    ]
  },
  CUP: {
    code: "CUP",
    number: "192",
    digits: 2,
    currency: "Cuban Peso",
    countries: [
      "Cuba"
    ]
  },
  CVE: {
    code: "CVE",
    number: "132",
    digits: 2,
    currency: "Cabo Verde Escudo",
    countries: [
      "Cabo Verde"
    ]
  },
  CZK: {
    code: "CZK",
    number: "203",
    digits: 2,
    currency: "Czech Koruna",
    countries: [
      "Czechia"
    ]
  },
  DJF: {
    code: "DJF",
    number: "262",
    digits: 0,
    currency: "Djibouti Franc",
    countries: [
      "Djibouti"
    ]
  },
  DKK: {
    code: "DKK",
    number: "208",
    digits: 2,
    currency: "Danish Krone",
    countries: [
      "Denmark",
      "Faroe Islands (The)",
      "Greenland"
    ]
  },
  DOP: {
    code: "DOP",
    number: "214",
    digits: 2,
    currency: "Dominican Peso",
    countries: [
      "Dominican Republic (The)"
    ]
  },
  DZD: {
    code: "DZD",
    number: "012",
    digits: 2,
    currency: "Algerian Dinar",
    countries: [
      "Algeria"
    ]
  },
  EGP: {
    code: "EGP",
    number: "818",
    digits: 2,
    currency: "Egyptian Pound",
    countries: [
      "Egypt"
    ]
  },
  ERN: {
    code: "ERN",
    number: "232",
    digits: 2,
    currency: "Nakfa",
    countries: [
      "Eritrea"
    ]
  },
  ETB: {
    code: "ETB",
    number: "230",
    digits: 2,
    currency: "Ethiopian Birr",
    countries: [
      "Ethiopia"
    ]
  },
  EUR: {
    code: "EUR",
    number: "978",
    digits: 2,
    currency: "Euro",
    countries: [
      "Andorra",
      "Austria",
      "Belgium",
      "Bulgaria",
      "Croatia",
      "Cyprus",
      "Estonia",
      "European Union",
      "Finland",
      "France",
      "French Guiana",
      "French Southern Territories (The)",
      "Germany",
      "Greece",
      "Guadeloupe",
      "Holy See (The)",
      "Ireland",
      "Italy",
      "Latvia",
      "Lithuania",
      "Luxembourg",
      "Malta",
      "Martinique",
      "Mayotte",
      "Monaco",
      "Montenegro",
      "Netherlands (The)",
      "Portugal",
      "Réunion",
      "Saint Barthélemy",
      "Saint Martin (French Part)",
      "Saint Pierre And Miquelon",
      "San Marino",
      "Slovakia",
      "Slovenia",
      "Spain",
      "Åland Islands"
    ]
  },
  FJD: {
    code: "FJD",
    number: "242",
    digits: 2,
    currency: "Fiji Dollar",
    countries: [
      "Fiji"
    ]
  },
  FKP: {
    code: "FKP",
    number: "238",
    digits: 2,
    currency: "Falkland Islands Pound",
    countries: [
      "Falkland Islands (The) [malvinas]"
    ]
  },
  GBP: {
    code: "GBP",
    number: "826",
    digits: 2,
    currency: "Pound Sterling",
    countries: [
      "Guernsey",
      "Isle Of Man",
      "Jersey",
      "United Kingdom Of Great Britain And Northern Ireland (The)"
    ]
  },
  GEL: {
    code: "GEL",
    number: "981",
    digits: 2,
    currency: "Lari",
    countries: [
      "Georgia"
    ]
  },
  GHS: {
    code: "GHS",
    number: "936",
    digits: 2,
    currency: "Ghana Cedi",
    countries: [
      "Ghana"
    ]
  },
  GIP: {
    code: "GIP",
    number: "292",
    digits: 2,
    currency: "Gibraltar Pound",
    countries: [
      "Gibraltar"
    ]
  },
  GMD: {
    code: "GMD",
    number: "270",
    digits: 2,
    currency: "Dalasi",
    countries: [
      "Gambia (The)"
    ]
  },
  GNF: {
    code: "GNF",
    number: "324",
    digits: 0,
    currency: "Guinean Franc",
    countries: [
      "Guinea"
    ]
  },
  GTQ: {
    code: "GTQ",
    number: "320",
    digits: 2,
    currency: "Quetzal",
    countries: [
      "Guatemala"
    ]
  },
  GYD: {
    code: "GYD",
    number: "328",
    digits: 2,
    currency: "Guyana Dollar",
    countries: [
      "Guyana"
    ]
  },
  HKD: {
    code: "HKD",
    number: "344",
    digits: 2,
    currency: "Hong Kong Dollar",
    countries: [
      "Hong Kong"
    ]
  },
  HNL: {
    code: "HNL",
    number: "340",
    digits: 2,
    currency: "Lempira",
    countries: [
      "Honduras"
    ]
  },
  HTG: {
    code: "HTG",
    number: "332",
    digits: 2,
    currency: "Gourde",
    countries: [
      "Haiti"
    ]
  },
  HUF: {
    code: "HUF",
    number: "348",
    digits: 2,
    currency: "Forint",
    countries: [
      "Hungary"
    ]
  },
  IDR: {
    code: "IDR",
    number: "360",
    digits: 2,
    currency: "Rupiah",
    countries: [
      "Indonesia"
    ]
  },
  ILS: {
    code: "ILS",
    number: "376",
    digits: 2,
    currency: "New Israeli Sheqel",
    countries: [
      "Israel"
    ]
  },
  INR: {
    code: "INR",
    number: "356",
    digits: 2,
    currency: "Indian Rupee",
    countries: [
      "Bhutan",
      "India"
    ]
  },
  IQD: {
    code: "IQD",
    number: "368",
    digits: 3,
    currency: "Iraqi Dinar",
    countries: [
      "Iraq"
    ]
  },
  IRR: {
    code: "IRR",
    number: "364",
    digits: 2,
    currency: "Iranian Rial",
    countries: [
      "Iran (Islamic Republic Of)"
    ]
  },
  ISK: {
    code: "ISK",
    number: "352",
    digits: 0,
    currency: "Iceland Krona",
    countries: [
      "Iceland"
    ]
  },
  JMD: {
    code: "JMD",
    number: "388",
    digits: 2,
    currency: "Jamaican Dollar",
    countries: [
      "Jamaica"
    ]
  },
  JOD: {
    code: "JOD",
    number: "400",
    digits: 3,
    currency: "Jordanian Dinar",
    countries: [
      "Jordan"
    ]
  },
  JPY: {
    code: "JPY",
    number: "392",
    digits: 0,
    currency: "Yen",
    countries: [
      "Japan"
    ]
  },
  KES: {
    code: "KES",
    number: "404",
    digits: 2,
    currency: "Kenyan Shilling",
    countries: [
      "Kenya"
    ]
  },
  KGS: {
    code: "KGS",
    number: "417",
    digits: 2,
    currency: "Som",
    countries: [
      "Kyrgyzstan"
    ]
  },
  KHR: {
    code: "KHR",
    number: "116",
    digits: 2,
    currency: "Riel",
    countries: [
      "Cambodia"
    ]
  },
  KMF: {
    code: "KMF",
    number: "174",
    digits: 0,
    currency: "Comorian Franc",
    countries: [
      "Comoros (The)"
    ]
  },
  KPW: {
    code: "KPW",
    number: "408",
    digits: 2,
    currency: "North Korean Won",
    countries: [
      "Korea (The Democratic People’s Republic Of)"
    ]
  },
  KRW: {
    code: "KRW",
    number: "410",
    digits: 0,
    currency: "Won",
    countries: [
      "Korea (The Republic Of)"
    ]
  },
  KWD: {
    code: "KWD",
    number: "414",
    digits: 3,
    currency: "Kuwaiti Dinar",
    countries: [
      "Kuwait"
    ]
  },
  KYD: {
    code: "KYD",
    number: "136",
    digits: 2,
    currency: "Cayman Islands Dollar",
    countries: [
      "Cayman Islands (The)"
    ]
  },
  KZT: {
    code: "KZT",
    number: "398",
    digits: 2,
    currency: "Tenge",
    countries: [
      "Kazakhstan"
    ]
  },
  LAK: {
    code: "LAK",
    number: "418",
    digits: 2,
    currency: "Lao Kip",
    countries: [
      "Lao People’s Democratic Republic (The)"
    ]
  },
  LBP: {
    code: "LBP",
    number: "422",
    digits: 2,
    currency: "Lebanese Pound",
    countries: [
      "Lebanon"
    ]
  },
  LKR: {
    code: "LKR",
    number: "144",
    digits: 2,
    currency: "Sri Lanka Rupee",
    countries: [
      "Sri Lanka"
    ]
  },
  LRD: {
    code: "LRD",
    number: "430",
    digits: 2,
    currency: "Liberian Dollar",
    countries: [
      "Liberia"
    ]
  },
  LSL: {
    code: "LSL",
    number: "426",
    digits: 2,
    currency: "Loti",
    countries: [
      "Lesotho"
    ]
  },
  LYD: {
    code: "LYD",
    number: "434",
    digits: 3,
    currency: "Libyan Dinar",
    countries: [
      "Libya"
    ]
  },
  MAD: {
    code: "MAD",
    number: "504",
    digits: 2,
    currency: "Moroccan Dirham",
    countries: [
      "Morocco",
      "Western Sahara"
    ]
  },
  MDL: {
    code: "MDL",
    number: "498",
    digits: 2,
    currency: "Moldovan Leu",
    countries: [
      "Moldova (The Republic Of)"
    ]
  },
  MGA: {
    code: "MGA",
    number: "969",
    digits: 2,
    currency: "Malagasy Ariary",
    countries: [
      "Madagascar"
    ]
  },
  MKD: {
    code: "MKD",
    number: "807",
    digits: 2,
    currency: "Denar",
    countries: [
      "North Macedonia"
    ]
  },
  MMK: {
    code: "MMK",
    number: "104",
    digits: 2,
    currency: "Kyat",
    countries: [
      "Myanmar"
    ]
  },
  MNT: {
    code: "MNT",
    number: "496",
    digits: 2,
    currency: "Tugrik",
    countries: [
      "Mongolia"
    ]
  },
  MOP: {
    code: "MOP",
    number: "446",
    digits: 2,
    currency: "Pataca",
    countries: [
      "Macao"
    ]
  },
  MRU: {
    code: "MRU",
    number: "929",
    digits: 2,
    currency: "Ouguiya",
    countries: [
      "Mauritania"
    ]
  },
  MUR: {
    code: "MUR",
    number: "480",
    digits: 2,
    currency: "Mauritius Rupee",
    countries: [
      "Mauritius"
    ]
  },
  MVR: {
    code: "MVR",
    number: "462",
    digits: 2,
    currency: "Rufiyaa",
    countries: [
      "Maldives"
    ]
  },
  MWK: {
    code: "MWK",
    number: "454",
    digits: 2,
    currency: "Malawi Kwacha",
    countries: [
      "Malawi"
    ]
  },
  MXN: {
    code: "MXN",
    number: "484",
    digits: 2,
    currency: "Mexican Peso",
    countries: [
      "Mexico"
    ]
  },
  MXV: {
    code: "MXV",
    number: "979",
    digits: 2,
    currency: "Mexican Unidad de Inversion (UDI)",
    countries: [
      "Mexico"
    ]
  },
  MYR: {
    code: "MYR",
    number: "458",
    digits: 2,
    currency: "Malaysian Ringgit",
    countries: [
      "Malaysia"
    ]
  },
  MZN: {
    code: "MZN",
    number: "943",
    digits: 2,
    currency: "Mozambique Metical",
    countries: [
      "Mozambique"
    ]
  },
  NAD: {
    code: "NAD",
    number: "516",
    digits: 2,
    currency: "Namibia Dollar",
    countries: [
      "Namibia"
    ]
  },
  NGN: {
    code: "NGN",
    number: "566",
    digits: 2,
    currency: "Naira",
    countries: [
      "Nigeria"
    ]
  },
  NIO: {
    code: "NIO",
    number: "558",
    digits: 2,
    currency: "Cordoba Oro",
    countries: [
      "Nicaragua"
    ]
  },
  NOK: {
    code: "NOK",
    number: "578",
    digits: 2,
    currency: "Norwegian Krone",
    countries: [
      "Bouvet Island",
      "Norway",
      "Svalbard And Jan Mayen"
    ]
  },
  NPR: {
    code: "NPR",
    number: "524",
    digits: 2,
    currency: "Nepalese Rupee",
    countries: [
      "Nepal"
    ]
  },
  NZD: {
    code: "NZD",
    number: "554",
    digits: 2,
    currency: "New Zealand Dollar",
    countries: [
      "Cook Islands (The)",
      "New Zealand",
      "Niue",
      "Pitcairn",
      "Tokelau"
    ]
  },
  OMR: {
    code: "OMR",
    number: "512",
    digits: 3,
    currency: "Rial Omani",
    countries: [
      "Oman"
    ]
  },
  PAB: {
    code: "PAB",
    number: "590",
    digits: 2,
    currency: "Balboa",
    countries: [
      "Panama"
    ]
  },
  PEN: {
    code: "PEN",
    number: "604",
    digits: 2,
    currency: "Sol",
    countries: [
      "Peru"
    ]
  },
  PGK: {
    code: "PGK",
    number: "598",
    digits: 2,
    currency: "Kina",
    countries: [
      "Papua New Guinea"
    ]
  },
  PHP: {
    code: "PHP",
    number: "608",
    digits: 2,
    currency: "Philippine Peso",
    countries: [
      "Philippines (The)"
    ]
  },
  PKR: {
    code: "PKR",
    number: "586",
    digits: 2,
    currency: "Pakistan Rupee",
    countries: [
      "Pakistan"
    ]
  },
  PLN: {
    code: "PLN",
    number: "985",
    digits: 2,
    currency: "Zloty",
    countries: [
      "Poland"
    ]
  },
  PYG: {
    code: "PYG",
    number: "600",
    digits: 0,
    currency: "Guarani",
    countries: [
      "Paraguay"
    ]
  },
  QAR: {
    code: "QAR",
    number: "634",
    digits: 2,
    currency: "Qatari Rial",
    countries: [
      "Qatar"
    ]
  },
  RON: {
    code: "RON",
    number: "946",
    digits: 2,
    currency: "Romanian Leu",
    countries: [
      "Romania"
    ]
  },
  RSD: {
    code: "RSD",
    number: "941",
    digits: 2,
    currency: "Serbian Dinar",
    countries: [
      "Serbia"
    ]
  },
  RUB: {
    code: "RUB",
    number: "643",
    digits: 2,
    currency: "Russian Ruble",
    countries: [
      "Russian Federation (The)"
    ]
  },
  RWF: {
    code: "RWF",
    number: "646",
    digits: 0,
    currency: "Rwanda Franc",
    countries: [
      "Rwanda"
    ]
  },
  SAR: {
    code: "SAR",
    number: "682",
    digits: 2,
    currency: "Saudi Riyal",
    countries: [
      "Saudi Arabia"
    ]
  },
  SBD: {
    code: "SBD",
    number: "090",
    digits: 2,
    currency: "Solomon Islands Dollar",
    countries: [
      "Solomon Islands"
    ]
  },
  SCR: {
    code: "SCR",
    number: "690",
    digits: 2,
    currency: "Seychelles Rupee",
    countries: [
      "Seychelles"
    ]
  },
  SDG: {
    code: "SDG",
    number: "938",
    digits: 2,
    currency: "Sudanese Pound",
    countries: [
      "Sudan (The)"
    ]
  },
  SEK: {
    code: "SEK",
    number: "752",
    digits: 2,
    currency: "Swedish Krona",
    countries: [
      "Sweden"
    ]
  },
  SGD: {
    code: "SGD",
    number: "702",
    digits: 2,
    currency: "Singapore Dollar",
    countries: [
      "Singapore"
    ]
  },
  SHP: {
    code: "SHP",
    number: "654",
    digits: 2,
    currency: "Saint Helena Pound",
    countries: [
      "Saint Helena, Ascension And Tristan Da Cunha"
    ]
  },
  SLE: {
    code: "SLE",
    number: "925",
    digits: 2,
    currency: "Leone",
    countries: [
      "Sierra Leone"
    ]
  },
  SOS: {
    code: "SOS",
    number: "706",
    digits: 2,
    currency: "Somali Shilling",
    countries: [
      "Somalia"
    ]
  },
  SRD: {
    code: "SRD",
    number: "968",
    digits: 2,
    currency: "Surinam Dollar",
    countries: [
      "Suriname"
    ]
  },
  SSP: {
    code: "SSP",
    number: "728",
    digits: 2,
    currency: "South Sudanese Pound",
    countries: [
      "South Sudan"
    ]
  },
  STN: {
    code: "STN",
    number: "930",
    digits: 2,
    currency: "Dobra",
    countries: [
      "Sao Tome And Principe"
    ]
  },
  SVC: {
    code: "SVC",
    number: "222",
    digits: 2,
    currency: "El Salvador Colon",
    countries: [
      "El Salvador"
    ]
  },
  SYP: {
    code: "SYP",
    number: "760",
    digits: 2,
    currency: "Syrian Pound",
    countries: [
      "Syrian Arab Republic"
    ]
  },
  SZL: {
    code: "SZL",
    number: "748",
    digits: 2,
    currency: "Lilangeni",
    countries: [
      "Eswatini"
    ]
  },
  THB: {
    code: "THB",
    number: "764",
    digits: 2,
    currency: "Baht",
    countries: [
      "Thailand"
    ]
  },
  TJS: {
    code: "TJS",
    number: "972",
    digits: 2,
    currency: "Somoni",
    countries: [
      "Tajikistan"
    ]
  },
  TMT: {
    code: "TMT",
    number: "934",
    digits: 2,
    currency: "Turkmenistan New Manat",
    countries: [
      "Turkmenistan"
    ]
  },
  TND: {
    code: "TND",
    number: "788",
    digits: 3,
    currency: "Tunisian Dinar",
    countries: [
      "Tunisia"
    ]
  },
  TOP: {
    code: "TOP",
    number: "776",
    digits: 2,
    currency: "Pa’anga",
    countries: [
      "Tonga"
    ]
  },
  TRY: {
    code: "TRY",
    number: "949",
    digits: 2,
    currency: "Turkish Lira",
    countries: [
      "Türki̇ye"
    ]
  },
  TTD: {
    code: "TTD",
    number: "780",
    digits: 2,
    currency: "Trinidad and Tobago Dollar",
    countries: [
      "Trinidad And Tobago"
    ]
  },
  TWD: {
    code: "TWD",
    number: "901",
    digits: 2,
    currency: "New Taiwan Dollar",
    countries: [
      "Taiwan (Province Of China)"
    ]
  },
  TZS: {
    code: "TZS",
    number: "834",
    digits: 2,
    currency: "Tanzanian Shilling",
    countries: [
      "Tanzania, United Republic Of"
    ]
  },
  UAH: {
    code: "UAH",
    number: "980",
    digits: 2,
    currency: "Hryvnia",
    countries: [
      "Ukraine"
    ]
  },
  UGX: {
    code: "UGX",
    number: "800",
    digits: 0,
    currency: "Uganda Shilling",
    countries: [
      "Uganda"
    ]
  },
  USD: {
    code: "USD",
    number: "840",
    digits: 2,
    currency: "US Dollar",
    countries: [
      "American Samoa",
      "Bonaire, Sint Eustatius And Saba",
      "British Indian Ocean Territory (The)",
      "Ecuador",
      "El Salvador",
      "Guam",
      "Haiti",
      "Marshall Islands (The)",
      "Micronesia (Federated States Of)",
      "Northern Mariana Islands (The)",
      "Palau",
      "Panama",
      "Puerto Rico",
      "Timor-Leste",
      "Turks And Caicos Islands (The)",
      "United States Minor Outlying Islands (The)",
      "United States Of America (The)",
      "Virgin Islands (British)",
      "Virgin Islands (U.S.)"
    ]
  },
  USN: {
    code: "USN",
    number: "997",
    digits: 2,
    currency: "US Dollar (Next day)",
    countries: [
      "United States Of America (The)"
    ]
  },
  UYI: {
    code: "UYI",
    number: "940",
    digits: 0,
    currency: "Uruguay Peso en Unidades Indexadas (UI)",
    countries: [
      "Uruguay"
    ]
  },
  UYU: {
    code: "UYU",
    number: "858",
    digits: 2,
    currency: "Peso Uruguayo",
    countries: [
      "Uruguay"
    ]
  },
  UYW: {
    code: "UYW",
    number: "927",
    digits: 4,
    currency: "Unidad Previsional",
    countries: [
      "Uruguay"
    ]
  },
  UZS: {
    code: "UZS",
    number: "860",
    digits: 2,
    currency: "Uzbekistan Sum",
    countries: [
      "Uzbekistan"
    ]
  },
  VED: {
    code: "VED",
    number: "926",
    digits: 2,
    currency: "Bolívar Soberano",
    countries: [
      "Venezuela (Bolivarian Republic Of)"
    ]
  },
  VES: {
    code: "VES",
    number: "928",
    digits: 2,
    currency: "Bolívar Soberano",
    countries: [
      "Venezuela (Bolivarian Republic Of)"
    ]
  },
  VND: {
    code: "VND",
    number: "704",
    digits: 0,
    currency: "Dong",
    countries: [
      "Viet Nam"
    ]
  },
  VUV: {
    code: "VUV",
    number: "548",
    digits: 0,
    currency: "Vatu",
    countries: [
      "Vanuatu"
    ]
  },
  WST: {
    code: "WST",
    number: "882",
    digits: 2,
    currency: "Tala",
    countries: [
      "Samoa"
    ]
  },
  XAD: {
    code: "XAD",
    number: "396",
    digits: 2,
    currency: "Arab Accounting Dinar",
    countries: [
      "Arab Monetary Fund"
    ]
  },
  XAF: {
    code: "XAF",
    number: "950",
    digits: 0,
    currency: "CFA Franc BEAC",
    countries: [
      "Cameroon",
      "Central African Republic (The)",
      "Chad",
      "Congo (The)",
      "Equatorial Guinea",
      "Gabon"
    ]
  },
  XAG: {
    code: "XAG",
    number: "961",
    digits: 0,
    currency: "Silver",
    countries: [
      "Zz11_Silver"
    ]
  },
  XAU: {
    code: "XAU",
    number: "959",
    digits: 0,
    currency: "Gold",
    countries: [
      "Zz08_Gold"
    ]
  },
  XBA: {
    code: "XBA",
    number: "955",
    digits: 0,
    currency: "Bond Markets Unit European Composite Unit (EURCO)",
    countries: [
      "Zz01_Bond Markets Unit European_Eurco"
    ]
  },
  XBB: {
    code: "XBB",
    number: "956",
    digits: 0,
    currency: "Bond Markets Unit European Monetary Unit (E.M.U.-6)",
    countries: [
      "Zz02_Bond Markets Unit European_Emu-6"
    ]
  },
  XBC: {
    code: "XBC",
    number: "957",
    digits: 0,
    currency: "Bond Markets Unit European Unit of Account 9 (E.U.A.-9)",
    countries: [
      "Zz03_Bond Markets Unit European_Eua-9"
    ]
  },
  XBD: {
    code: "XBD",
    number: "958",
    digits: 0,
    currency: "Bond Markets Unit European Unit of Account 17 (E.U.A.-17)",
    countries: [
      "Zz04_Bond Markets Unit European_Eua-17"
    ]
  },
  XCD: {
    code: "XCD",
    number: "951",
    digits: 2,
    currency: "East Caribbean Dollar",
    countries: [
      "Anguilla",
      "Antigua And Barbuda",
      "Dominica",
      "Grenada",
      "Montserrat",
      "Saint Kitts And Nevis",
      "Saint Lucia",
      "Saint Vincent And The Grenadines"
    ]
  },
  XCG: {
    code: "XCG",
    number: "532",
    digits: 2,
    currency: "Caribbean Guilder",
    countries: [
      "Curaçao",
      "Sint Maarten (Dutch Part)"
    ]
  },
  XDR: {
    code: "XDR",
    number: "960",
    digits: 0,
    currency: "SDR (Special Drawing Right)",
    countries: [
      "International Monetary Fund (Imf)"
    ]
  },
  XOF: {
    code: "XOF",
    number: "952",
    digits: 0,
    currency: "CFA Franc BCEAO",
    countries: [
      "Benin",
      "Burkina Faso",
      "Côte D'Ivoire",
      "Guinea-Bissau",
      "Mali",
      "Niger (The)",
      "Senegal",
      "Togo"
    ]
  },
  XPD: {
    code: "XPD",
    number: "964",
    digits: 0,
    currency: "Palladium",
    countries: [
      "Zz09_Palladium"
    ]
  },
  XPF: {
    code: "XPF",
    number: "953",
    digits: 0,
    currency: "CFP Franc",
    countries: [
      "French Polynesia",
      "New Caledonia",
      "Wallis And Futuna"
    ]
  },
  XPT: {
    code: "XPT",
    number: "962",
    digits: 0,
    currency: "Platinum",
    countries: [
      "Zz10_Platinum"
    ]
  },
  XSU: {
    code: "XSU",
    number: "994",
    digits: 0,
    currency: "Sucre",
    countries: [
      "Sistema Unitario De Compensacion Regional De Pagos \"sucre\""
    ]
  },
  XTS: {
    code: "XTS",
    number: "963",
    digits: 0,
    currency: "Codes specifically reserved for testing purposes",
    countries: [
      "Zz06_Testing_Code"
    ]
  },
  XUA: {
    code: "XUA",
    number: "965",
    digits: 0,
    currency: "ADB Unit of Account",
    countries: [
      "Member Countries Of The African Development Bank Group"
    ]
  },
  XXX: {
    code: "XXX",
    number: "999",
    digits: 0,
    currency: "The codes assigned for transactions where no currency is involved",
    countries: [
      "Zz07_No_Currency"
    ]
  },
  YER: {
    code: "YER",
    number: "886",
    digits: 2,
    currency: "Yemeni Rial",
    countries: [
      "Yemen"
    ]
  },
  ZAR: {
    code: "ZAR",
    number: "710",
    digits: 2,
    currency: "Rand",
    countries: [
      "Lesotho",
      "Namibia",
      "South Africa"
    ]
  },
  ZMW: {
    code: "ZMW",
    number: "967",
    digits: 2,
    currency: "Zambian Kwacha",
    countries: [
      "Zambia"
    ]
  },
  ZWG: {
    code: "ZWG",
    number: "924",
    digits: 2,
    currency: "Zimbabwe Gold",
    countries: [
      "Zimbabwe"
    ]
  }
} as const;

/**
 * ISO 4217 alphabetic code literals.
 *
 * **Example** (Check an ISO 4217 code literal)
 *
 * ```ts
 * import { CurrencyCodeDataCodeValues } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataCodeValues.includes("USD"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataCodeValues = [
  "AED",
  "AFN",
  "ALL",
  "AMD",
  "AOA",
  "ARS",
  "AUD",
  "AWG",
  "AZN",
  "BAM",
  "BBD",
  "BDT",
  "BHD",
  "BIF",
  "BMD",
  "BND",
  "BOB",
  "BOV",
  "BRL",
  "BSD",
  "BTN",
  "BWP",
  "BYN",
  "BZD",
  "CAD",
  "CDF",
  "CHE",
  "CHF",
  "CHW",
  "CLF",
  "CLP",
  "CNY",
  "COP",
  "COU",
  "CRC",
  "CUP",
  "CVE",
  "CZK",
  "DJF",
  "DKK",
  "DOP",
  "DZD",
  "EGP",
  "ERN",
  "ETB",
  "EUR",
  "FJD",
  "FKP",
  "GBP",
  "GEL",
  "GHS",
  "GIP",
  "GMD",
  "GNF",
  "GTQ",
  "GYD",
  "HKD",
  "HNL",
  "HTG",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "IQD",
  "IRR",
  "ISK",
  "JMD",
  "JOD",
  "JPY",
  "KES",
  "KGS",
  "KHR",
  "KMF",
  "KPW",
  "KRW",
  "KWD",
  "KYD",
  "KZT",
  "LAK",
  "LBP",
  "LKR",
  "LRD",
  "LSL",
  "LYD",
  "MAD",
  "MDL",
  "MGA",
  "MKD",
  "MMK",
  "MNT",
  "MOP",
  "MRU",
  "MUR",
  "MVR",
  "MWK",
  "MXN",
  "MXV",
  "MYR",
  "MZN",
  "NAD",
  "NGN",
  "NIO",
  "NOK",
  "NPR",
  "NZD",
  "OMR",
  "PAB",
  "PEN",
  "PGK",
  "PHP",
  "PKR",
  "PLN",
  "PYG",
  "QAR",
  "RON",
  "RSD",
  "RUB",
  "RWF",
  "SAR",
  "SBD",
  "SCR",
  "SDG",
  "SEK",
  "SGD",
  "SHP",
  "SLE",
  "SOS",
  "SRD",
  "SSP",
  "STN",
  "SVC",
  "SYP",
  "SZL",
  "THB",
  "TJS",
  "TMT",
  "TND",
  "TOP",
  "TRY",
  "TTD",
  "TWD",
  "TZS",
  "UAH",
  "UGX",
  "USD",
  "USN",
  "UYI",
  "UYU",
  "UYW",
  "UZS",
  "VED",
  "VES",
  "VND",
  "VUV",
  "WST",
  "XAD",
  "XAF",
  "XAG",
  "XAU",
  "XBA",
  "XBB",
  "XBC",
  "XBD",
  "XCD",
  "XCG",
  "XDR",
  "XOF",
  "XPD",
  "XPF",
  "XPT",
  "XSU",
  "XTS",
  "XUA",
  "XXX",
  "YER",
  "ZAR",
  "ZMW",
  "ZWG"
] as const;

/**
 * ISO 4217 currency names keyed by alphabetic code.
 *
 * **Example** (Look up a currency name by code)
 *
 * ```ts
 * import { CurrencyCodeDataNameByCode } from "@beep/data/generated/iso4217"
 *
 * console.assert(CurrencyCodeDataNameByCode.USD === "US Dollar")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataNameByCode = {
  AED: "UAE Dirham",
  AFN: "Afghani",
  ALL: "Lek",
  AMD: "Armenian Dram",
  AOA: "Kwanza",
  ARS: "Argentine Peso",
  AUD: "Australian Dollar",
  AWG: "Aruban Florin",
  AZN: "Azerbaijan Manat",
  BAM: "Convertible Mark",
  BBD: "Barbados Dollar",
  BDT: "Taka",
  BHD: "Bahraini Dinar",
  BIF: "Burundi Franc",
  BMD: "Bermudian Dollar",
  BND: "Brunei Dollar",
  BOB: "Boliviano",
  BOV: "Mvdol",
  BRL: "Brazilian Real",
  BSD: "Bahamian Dollar",
  BTN: "Ngultrum",
  BWP: "Pula",
  BYN: "Belarusian Ruble",
  BZD: "Belize Dollar",
  CAD: "Canadian Dollar",
  CDF: "Congolese Franc",
  CHE: "WIR Euro",
  CHF: "Swiss Franc",
  CHW: "WIR Franc",
  CLF: "Unidad de Fomento",
  CLP: "Chilean Peso",
  CNY: "Yuan Renminbi",
  COP: "Colombian Peso",
  COU: "Unidad de Valor Real",
  CRC: "Costa Rican Colon",
  CUP: "Cuban Peso",
  CVE: "Cabo Verde Escudo",
  CZK: "Czech Koruna",
  DJF: "Djibouti Franc",
  DKK: "Danish Krone",
  DOP: "Dominican Peso",
  DZD: "Algerian Dinar",
  EGP: "Egyptian Pound",
  ERN: "Nakfa",
  ETB: "Ethiopian Birr",
  EUR: "Euro",
  FJD: "Fiji Dollar",
  FKP: "Falkland Islands Pound",
  GBP: "Pound Sterling",
  GEL: "Lari",
  GHS: "Ghana Cedi",
  GIP: "Gibraltar Pound",
  GMD: "Dalasi",
  GNF: "Guinean Franc",
  GTQ: "Quetzal",
  GYD: "Guyana Dollar",
  HKD: "Hong Kong Dollar",
  HNL: "Lempira",
  HTG: "Gourde",
  HUF: "Forint",
  IDR: "Rupiah",
  ILS: "New Israeli Sheqel",
  INR: "Indian Rupee",
  IQD: "Iraqi Dinar",
  IRR: "Iranian Rial",
  ISK: "Iceland Krona",
  JMD: "Jamaican Dollar",
  JOD: "Jordanian Dinar",
  JPY: "Yen",
  KES: "Kenyan Shilling",
  KGS: "Som",
  KHR: "Riel",
  KMF: "Comorian Franc",
  KPW: "North Korean Won",
  KRW: "Won",
  KWD: "Kuwaiti Dinar",
  KYD: "Cayman Islands Dollar",
  KZT: "Tenge",
  LAK: "Lao Kip",
  LBP: "Lebanese Pound",
  LKR: "Sri Lanka Rupee",
  LRD: "Liberian Dollar",
  LSL: "Loti",
  LYD: "Libyan Dinar",
  MAD: "Moroccan Dirham",
  MDL: "Moldovan Leu",
  MGA: "Malagasy Ariary",
  MKD: "Denar",
  MMK: "Kyat",
  MNT: "Tugrik",
  MOP: "Pataca",
  MRU: "Ouguiya",
  MUR: "Mauritius Rupee",
  MVR: "Rufiyaa",
  MWK: "Malawi Kwacha",
  MXN: "Mexican Peso",
  MXV: "Mexican Unidad de Inversion (UDI)",
  MYR: "Malaysian Ringgit",
  MZN: "Mozambique Metical",
  NAD: "Namibia Dollar",
  NGN: "Naira",
  NIO: "Cordoba Oro",
  NOK: "Norwegian Krone",
  NPR: "Nepalese Rupee",
  NZD: "New Zealand Dollar",
  OMR: "Rial Omani",
  PAB: "Balboa",
  PEN: "Sol",
  PGK: "Kina",
  PHP: "Philippine Peso",
  PKR: "Pakistan Rupee",
  PLN: "Zloty",
  PYG: "Guarani",
  QAR: "Qatari Rial",
  RON: "Romanian Leu",
  RSD: "Serbian Dinar",
  RUB: "Russian Ruble",
  RWF: "Rwanda Franc",
  SAR: "Saudi Riyal",
  SBD: "Solomon Islands Dollar",
  SCR: "Seychelles Rupee",
  SDG: "Sudanese Pound",
  SEK: "Swedish Krona",
  SGD: "Singapore Dollar",
  SHP: "Saint Helena Pound",
  SLE: "Leone",
  SOS: "Somali Shilling",
  SRD: "Surinam Dollar",
  SSP: "South Sudanese Pound",
  STN: "Dobra",
  SVC: "El Salvador Colon",
  SYP: "Syrian Pound",
  SZL: "Lilangeni",
  THB: "Baht",
  TJS: "Somoni",
  TMT: "Turkmenistan New Manat",
  TND: "Tunisian Dinar",
  TOP: "Pa’anga",
  TRY: "Turkish Lira",
  TTD: "Trinidad and Tobago Dollar",
  TWD: "New Taiwan Dollar",
  TZS: "Tanzanian Shilling",
  UAH: "Hryvnia",
  UGX: "Uganda Shilling",
  USD: "US Dollar",
  USN: "US Dollar (Next day)",
  UYI: "Uruguay Peso en Unidades Indexadas (UI)",
  UYU: "Peso Uruguayo",
  UYW: "Unidad Previsional",
  UZS: "Uzbekistan Sum",
  VED: "Bolívar Soberano",
  VES: "Bolívar Soberano",
  VND: "Dong",
  VUV: "Vatu",
  WST: "Tala",
  XAD: "Arab Accounting Dinar",
  XAF: "CFA Franc BEAC",
  XAG: "Silver",
  XAU: "Gold",
  XBA: "Bond Markets Unit European Composite Unit (EURCO)",
  XBB: "Bond Markets Unit European Monetary Unit (E.M.U.-6)",
  XBC: "Bond Markets Unit European Unit of Account 9 (E.U.A.-9)",
  XBD: "Bond Markets Unit European Unit of Account 17 (E.U.A.-17)",
  XCD: "East Caribbean Dollar",
  XCG: "Caribbean Guilder",
  XDR: "SDR (Special Drawing Right)",
  XOF: "CFA Franc BCEAO",
  XPD: "Palladium",
  XPF: "CFP Franc",
  XPT: "Platinum",
  XSU: "Sucre",
  XTS: "Codes specifically reserved for testing purposes",
  XUA: "ADB Unit of Account",
  XXX: "The codes assigned for transactions where no currency is involved",
  YER: "Yemeni Rial",
  ZAR: "Rand",
  ZMW: "Zambian Kwacha",
  ZWG: "Zimbabwe Gold"
} as const;

/**
 * ISO 4217 alphabetic code to currency-name literal pairs.
 *
 * **Example** (Find a code and name pair)
 *
 * ```ts
 * import { CurrencyCodeDataCodeNamePairs } from "@beep/data/generated/iso4217"
 *
 * const sample = CurrencyCodeDataCodeNamePairs.find(([code]) => code === "USD")
 * console.assert(sample?.[1] === "US Dollar")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CurrencyCodeDataCodeNamePairs = [
  [
    "AED",
    "UAE Dirham"
  ],
  [
    "AFN",
    "Afghani"
  ],
  [
    "ALL",
    "Lek"
  ],
  [
    "AMD",
    "Armenian Dram"
  ],
  [
    "AOA",
    "Kwanza"
  ],
  [
    "ARS",
    "Argentine Peso"
  ],
  [
    "AUD",
    "Australian Dollar"
  ],
  [
    "AWG",
    "Aruban Florin"
  ],
  [
    "AZN",
    "Azerbaijan Manat"
  ],
  [
    "BAM",
    "Convertible Mark"
  ],
  [
    "BBD",
    "Barbados Dollar"
  ],
  [
    "BDT",
    "Taka"
  ],
  [
    "BHD",
    "Bahraini Dinar"
  ],
  [
    "BIF",
    "Burundi Franc"
  ],
  [
    "BMD",
    "Bermudian Dollar"
  ],
  [
    "BND",
    "Brunei Dollar"
  ],
  [
    "BOB",
    "Boliviano"
  ],
  [
    "BOV",
    "Mvdol"
  ],
  [
    "BRL",
    "Brazilian Real"
  ],
  [
    "BSD",
    "Bahamian Dollar"
  ],
  [
    "BTN",
    "Ngultrum"
  ],
  [
    "BWP",
    "Pula"
  ],
  [
    "BYN",
    "Belarusian Ruble"
  ],
  [
    "BZD",
    "Belize Dollar"
  ],
  [
    "CAD",
    "Canadian Dollar"
  ],
  [
    "CDF",
    "Congolese Franc"
  ],
  [
    "CHE",
    "WIR Euro"
  ],
  [
    "CHF",
    "Swiss Franc"
  ],
  [
    "CHW",
    "WIR Franc"
  ],
  [
    "CLF",
    "Unidad de Fomento"
  ],
  [
    "CLP",
    "Chilean Peso"
  ],
  [
    "CNY",
    "Yuan Renminbi"
  ],
  [
    "COP",
    "Colombian Peso"
  ],
  [
    "COU",
    "Unidad de Valor Real"
  ],
  [
    "CRC",
    "Costa Rican Colon"
  ],
  [
    "CUP",
    "Cuban Peso"
  ],
  [
    "CVE",
    "Cabo Verde Escudo"
  ],
  [
    "CZK",
    "Czech Koruna"
  ],
  [
    "DJF",
    "Djibouti Franc"
  ],
  [
    "DKK",
    "Danish Krone"
  ],
  [
    "DOP",
    "Dominican Peso"
  ],
  [
    "DZD",
    "Algerian Dinar"
  ],
  [
    "EGP",
    "Egyptian Pound"
  ],
  [
    "ERN",
    "Nakfa"
  ],
  [
    "ETB",
    "Ethiopian Birr"
  ],
  [
    "EUR",
    "Euro"
  ],
  [
    "FJD",
    "Fiji Dollar"
  ],
  [
    "FKP",
    "Falkland Islands Pound"
  ],
  [
    "GBP",
    "Pound Sterling"
  ],
  [
    "GEL",
    "Lari"
  ],
  [
    "GHS",
    "Ghana Cedi"
  ],
  [
    "GIP",
    "Gibraltar Pound"
  ],
  [
    "GMD",
    "Dalasi"
  ],
  [
    "GNF",
    "Guinean Franc"
  ],
  [
    "GTQ",
    "Quetzal"
  ],
  [
    "GYD",
    "Guyana Dollar"
  ],
  [
    "HKD",
    "Hong Kong Dollar"
  ],
  [
    "HNL",
    "Lempira"
  ],
  [
    "HTG",
    "Gourde"
  ],
  [
    "HUF",
    "Forint"
  ],
  [
    "IDR",
    "Rupiah"
  ],
  [
    "ILS",
    "New Israeli Sheqel"
  ],
  [
    "INR",
    "Indian Rupee"
  ],
  [
    "IQD",
    "Iraqi Dinar"
  ],
  [
    "IRR",
    "Iranian Rial"
  ],
  [
    "ISK",
    "Iceland Krona"
  ],
  [
    "JMD",
    "Jamaican Dollar"
  ],
  [
    "JOD",
    "Jordanian Dinar"
  ],
  [
    "JPY",
    "Yen"
  ],
  [
    "KES",
    "Kenyan Shilling"
  ],
  [
    "KGS",
    "Som"
  ],
  [
    "KHR",
    "Riel"
  ],
  [
    "KMF",
    "Comorian Franc"
  ],
  [
    "KPW",
    "North Korean Won"
  ],
  [
    "KRW",
    "Won"
  ],
  [
    "KWD",
    "Kuwaiti Dinar"
  ],
  [
    "KYD",
    "Cayman Islands Dollar"
  ],
  [
    "KZT",
    "Tenge"
  ],
  [
    "LAK",
    "Lao Kip"
  ],
  [
    "LBP",
    "Lebanese Pound"
  ],
  [
    "LKR",
    "Sri Lanka Rupee"
  ],
  [
    "LRD",
    "Liberian Dollar"
  ],
  [
    "LSL",
    "Loti"
  ],
  [
    "LYD",
    "Libyan Dinar"
  ],
  [
    "MAD",
    "Moroccan Dirham"
  ],
  [
    "MDL",
    "Moldovan Leu"
  ],
  [
    "MGA",
    "Malagasy Ariary"
  ],
  [
    "MKD",
    "Denar"
  ],
  [
    "MMK",
    "Kyat"
  ],
  [
    "MNT",
    "Tugrik"
  ],
  [
    "MOP",
    "Pataca"
  ],
  [
    "MRU",
    "Ouguiya"
  ],
  [
    "MUR",
    "Mauritius Rupee"
  ],
  [
    "MVR",
    "Rufiyaa"
  ],
  [
    "MWK",
    "Malawi Kwacha"
  ],
  [
    "MXN",
    "Mexican Peso"
  ],
  [
    "MXV",
    "Mexican Unidad de Inversion (UDI)"
  ],
  [
    "MYR",
    "Malaysian Ringgit"
  ],
  [
    "MZN",
    "Mozambique Metical"
  ],
  [
    "NAD",
    "Namibia Dollar"
  ],
  [
    "NGN",
    "Naira"
  ],
  [
    "NIO",
    "Cordoba Oro"
  ],
  [
    "NOK",
    "Norwegian Krone"
  ],
  [
    "NPR",
    "Nepalese Rupee"
  ],
  [
    "NZD",
    "New Zealand Dollar"
  ],
  [
    "OMR",
    "Rial Omani"
  ],
  [
    "PAB",
    "Balboa"
  ],
  [
    "PEN",
    "Sol"
  ],
  [
    "PGK",
    "Kina"
  ],
  [
    "PHP",
    "Philippine Peso"
  ],
  [
    "PKR",
    "Pakistan Rupee"
  ],
  [
    "PLN",
    "Zloty"
  ],
  [
    "PYG",
    "Guarani"
  ],
  [
    "QAR",
    "Qatari Rial"
  ],
  [
    "RON",
    "Romanian Leu"
  ],
  [
    "RSD",
    "Serbian Dinar"
  ],
  [
    "RUB",
    "Russian Ruble"
  ],
  [
    "RWF",
    "Rwanda Franc"
  ],
  [
    "SAR",
    "Saudi Riyal"
  ],
  [
    "SBD",
    "Solomon Islands Dollar"
  ],
  [
    "SCR",
    "Seychelles Rupee"
  ],
  [
    "SDG",
    "Sudanese Pound"
  ],
  [
    "SEK",
    "Swedish Krona"
  ],
  [
    "SGD",
    "Singapore Dollar"
  ],
  [
    "SHP",
    "Saint Helena Pound"
  ],
  [
    "SLE",
    "Leone"
  ],
  [
    "SOS",
    "Somali Shilling"
  ],
  [
    "SRD",
    "Surinam Dollar"
  ],
  [
    "SSP",
    "South Sudanese Pound"
  ],
  [
    "STN",
    "Dobra"
  ],
  [
    "SVC",
    "El Salvador Colon"
  ],
  [
    "SYP",
    "Syrian Pound"
  ],
  [
    "SZL",
    "Lilangeni"
  ],
  [
    "THB",
    "Baht"
  ],
  [
    "TJS",
    "Somoni"
  ],
  [
    "TMT",
    "Turkmenistan New Manat"
  ],
  [
    "TND",
    "Tunisian Dinar"
  ],
  [
    "TOP",
    "Pa’anga"
  ],
  [
    "TRY",
    "Turkish Lira"
  ],
  [
    "TTD",
    "Trinidad and Tobago Dollar"
  ],
  [
    "TWD",
    "New Taiwan Dollar"
  ],
  [
    "TZS",
    "Tanzanian Shilling"
  ],
  [
    "UAH",
    "Hryvnia"
  ],
  [
    "UGX",
    "Uganda Shilling"
  ],
  [
    "USD",
    "US Dollar"
  ],
  [
    "USN",
    "US Dollar (Next day)"
  ],
  [
    "UYI",
    "Uruguay Peso en Unidades Indexadas (UI)"
  ],
  [
    "UYU",
    "Peso Uruguayo"
  ],
  [
    "UYW",
    "Unidad Previsional"
  ],
  [
    "UZS",
    "Uzbekistan Sum"
  ],
  [
    "VED",
    "Bolívar Soberano"
  ],
  [
    "VES",
    "Bolívar Soberano"
  ],
  [
    "VND",
    "Dong"
  ],
  [
    "VUV",
    "Vatu"
  ],
  [
    "WST",
    "Tala"
  ],
  [
    "XAD",
    "Arab Accounting Dinar"
  ],
  [
    "XAF",
    "CFA Franc BEAC"
  ],
  [
    "XAG",
    "Silver"
  ],
  [
    "XAU",
    "Gold"
  ],
  [
    "XBA",
    "Bond Markets Unit European Composite Unit (EURCO)"
  ],
  [
    "XBB",
    "Bond Markets Unit European Monetary Unit (E.M.U.-6)"
  ],
  [
    "XBC",
    "Bond Markets Unit European Unit of Account 9 (E.U.A.-9)"
  ],
  [
    "XBD",
    "Bond Markets Unit European Unit of Account 17 (E.U.A.-17)"
  ],
  [
    "XCD",
    "East Caribbean Dollar"
  ],
  [
    "XCG",
    "Caribbean Guilder"
  ],
  [
    "XDR",
    "SDR (Special Drawing Right)"
  ],
  [
    "XOF",
    "CFA Franc BCEAO"
  ],
  [
    "XPD",
    "Palladium"
  ],
  [
    "XPF",
    "CFP Franc"
  ],
  [
    "XPT",
    "Platinum"
  ],
  [
    "XSU",
    "Sucre"
  ],
  [
    "XTS",
    "Codes specifically reserved for testing purposes"
  ],
  [
    "XUA",
    "ADB Unit of Account"
  ],
  [
    "XXX",
    "The codes assigned for transactions where no currency is involved"
  ],
  [
    "YER",
    "Yemeni Rial"
  ],
  [
    "ZAR",
    "Rand"
  ],
  [
    "ZMW",
    "Zambian Kwacha"
  ],
  [
    "ZWG",
    "Zimbabwe Gold"
  ]
] as const;
