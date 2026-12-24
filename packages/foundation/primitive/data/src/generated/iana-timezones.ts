/**
 * Generated IANA tzdb timezone data.
 *
 * Source: https://data.iana.org/time-zones/tzdata-latest.tar.gz
 * Version: 2026c
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Stable source metadata for the official IANA tzdb data-only distribution.
 *
 * **Example** (Read the tzdb feed metadata)
 *
 * ```ts
 * import { TimezoneDataMetadata } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneDataMetadata.version === "2026c")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataMetadata = {
  sourceUrl: "https://data.iana.org/time-zones/tzdata-latest.tar.gz",
  version: "2026c",
  sha256: "e4a178a4477f3d0ea77cc31828ff72aa38feff8d61aa13e7e99e142e9d902be4"
} as const;

/**
 * IANA tzdb version.
 *
 * **Example** (Read the tzdb version)
 *
 * ```ts
 * import { TimezoneDataVersion } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneDataVersion === "2026c")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataVersion = "2026c" as const;

/**
 * IANA tzdb data-only source URL.
 *
 * **Example** (Read the tzdb source URL)
 *
 * ```ts
 * import { TimezoneDataSourceUrl } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneDataSourceUrl.endsWith("tzdata-latest.tar.gz"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataSourceUrl = "https://data.iana.org/time-zones/tzdata-latest.tar.gz" as const;

/**
 * SHA-256 digest of the official source payload used for this generated module.
 *
 * **Example** (Read the tzdb source digest)
 *
 * ```ts
 * import { TimezoneDataSourceSha256 } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneDataSourceSha256.length === 64)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataSourceSha256 = "e4a178a4477f3d0ea77cc31828ff72aa38feff8d61aa13e7e99e142e9d902be4" as const;

/**
 * Normalized IANA timezone entries.
 *
 * **Example** (Find a timezone entry by name)
 *
 * ```ts
 * import { TimezoneDataValues } from "@beep/data/generated/iana-timezones"
 *
 * const sample = TimezoneDataValues.find((entry) => entry.name === "UTC")
 * console.assert(sample?.name === "UTC")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataValues = [
  {
    name: "Africa/Abidjan"
  },
  {
    name: "Africa/Accra"
  },
  {
    name: "Africa/Addis_Ababa"
  },
  {
    name: "Africa/Algiers"
  },
  {
    name: "Africa/Asmara"
  },
  {
    name: "Africa/Asmera"
  },
  {
    name: "Africa/Bamako"
  },
  {
    name: "Africa/Bangui"
  },
  {
    name: "Africa/Banjul"
  },
  {
    name: "Africa/Bissau"
  },
  {
    name: "Africa/Blantyre"
  },
  {
    name: "Africa/Brazzaville"
  },
  {
    name: "Africa/Bujumbura"
  },
  {
    name: "Africa/Cairo"
  },
  {
    name: "Africa/Casablanca"
  },
  {
    name: "Africa/Ceuta"
  },
  {
    name: "Africa/Conakry"
  },
  {
    name: "Africa/Dakar"
  },
  {
    name: "Africa/Dar_es_Salaam"
  },
  {
    name: "Africa/Djibouti"
  },
  {
    name: "Africa/Douala"
  },
  {
    name: "Africa/El_Aaiun"
  },
  {
    name: "Africa/Freetown"
  },
  {
    name: "Africa/Gaborone"
  },
  {
    name: "Africa/Harare"
  },
  {
    name: "Africa/Johannesburg"
  },
  {
    name: "Africa/Juba"
  },
  {
    name: "Africa/Kampala"
  },
  {
    name: "Africa/Khartoum"
  },
  {
    name: "Africa/Kigali"
  },
  {
    name: "Africa/Kinshasa"
  },
  {
    name: "Africa/Lagos"
  },
  {
    name: "Africa/Libreville"
  },
  {
    name: "Africa/Lome"
  },
  {
    name: "Africa/Luanda"
  },
  {
    name: "Africa/Lubumbashi"
  },
  {
    name: "Africa/Lusaka"
  },
  {
    name: "Africa/Malabo"
  },
  {
    name: "Africa/Maputo"
  },
  {
    name: "Africa/Maseru"
  },
  {
    name: "Africa/Mbabane"
  },
  {
    name: "Africa/Mogadishu"
  },
  {
    name: "Africa/Monrovia"
  },
  {
    name: "Africa/Nairobi"
  },
  {
    name: "Africa/Ndjamena"
  },
  {
    name: "Africa/Niamey"
  },
  {
    name: "Africa/Nouakchott"
  },
  {
    name: "Africa/Ouagadougou"
  },
  {
    name: "Africa/Porto-Novo"
  },
  {
    name: "Africa/Sao_Tome"
  },
  {
    name: "Africa/Timbuktu"
  },
  {
    name: "Africa/Tripoli"
  },
  {
    name: "Africa/Tunis"
  },
  {
    name: "Africa/Windhoek"
  },
  {
    name: "America/Adak"
  },
  {
    name: "America/Anchorage"
  },
  {
    name: "America/Anguilla"
  },
  {
    name: "America/Antigua"
  },
  {
    name: "America/Araguaina"
  },
  {
    name: "America/Argentina/Buenos_Aires"
  },
  {
    name: "America/Argentina/Catamarca"
  },
  {
    name: "America/Argentina/ComodRivadavia"
  },
  {
    name: "America/Argentina/Cordoba"
  },
  {
    name: "America/Argentina/Jujuy"
  },
  {
    name: "America/Argentina/La_Rioja"
  },
  {
    name: "America/Argentina/Mendoza"
  },
  {
    name: "America/Argentina/Rio_Gallegos"
  },
  {
    name: "America/Argentina/Salta"
  },
  {
    name: "America/Argentina/San_Juan"
  },
  {
    name: "America/Argentina/San_Luis"
  },
  {
    name: "America/Argentina/Tucuman"
  },
  {
    name: "America/Argentina/Ushuaia"
  },
  {
    name: "America/Aruba"
  },
  {
    name: "America/Asuncion"
  },
  {
    name: "America/Atikokan"
  },
  {
    name: "America/Atka"
  },
  {
    name: "America/Bahia"
  },
  {
    name: "America/Bahia_Banderas"
  },
  {
    name: "America/Barbados"
  },
  {
    name: "America/Belem"
  },
  {
    name: "America/Belize"
  },
  {
    name: "America/Blanc-Sablon"
  },
  {
    name: "America/Boa_Vista"
  },
  {
    name: "America/Bogota"
  },
  {
    name: "America/Boise"
  },
  {
    name: "America/Buenos_Aires"
  },
  {
    name: "America/Cambridge_Bay"
  },
  {
    name: "America/Campo_Grande"
  },
  {
    name: "America/Cancun"
  },
  {
    name: "America/Caracas"
  },
  {
    name: "America/Catamarca"
  },
  {
    name: "America/Cayenne"
  },
  {
    name: "America/Cayman"
  },
  {
    name: "America/Chicago"
  },
  {
    name: "America/Chihuahua"
  },
  {
    name: "America/Ciudad_Juarez"
  },
  {
    name: "America/Coral_Harbour"
  },
  {
    name: "America/Cordoba"
  },
  {
    name: "America/Costa_Rica"
  },
  {
    name: "America/Coyhaique"
  },
  {
    name: "America/Creston"
  },
  {
    name: "America/Cuiaba"
  },
  {
    name: "America/Curacao"
  },
  {
    name: "America/Danmarkshavn"
  },
  {
    name: "America/Dawson"
  },
  {
    name: "America/Dawson_Creek"
  },
  {
    name: "America/Denver"
  },
  {
    name: "America/Detroit"
  },
  {
    name: "America/Dominica"
  },
  {
    name: "America/Edmonton"
  },
  {
    name: "America/Eirunepe"
  },
  {
    name: "America/El_Salvador"
  },
  {
    name: "America/Ensenada"
  },
  {
    name: "America/Fort_Nelson"
  },
  {
    name: "America/Fort_Wayne"
  },
  {
    name: "America/Fortaleza"
  },
  {
    name: "America/Glace_Bay"
  },
  {
    name: "America/Godthab"
  },
  {
    name: "America/Goose_Bay"
  },
  {
    name: "America/Grand_Turk"
  },
  {
    name: "America/Grenada"
  },
  {
    name: "America/Guadeloupe"
  },
  {
    name: "America/Guatemala"
  },
  {
    name: "America/Guayaquil"
  },
  {
    name: "America/Guyana"
  },
  {
    name: "America/Halifax"
  },
  {
    name: "America/Havana"
  },
  {
    name: "America/Hermosillo"
  },
  {
    name: "America/Indiana/Indianapolis"
  },
  {
    name: "America/Indiana/Knox"
  },
  {
    name: "America/Indiana/Marengo"
  },
  {
    name: "America/Indiana/Petersburg"
  },
  {
    name: "America/Indiana/Tell_City"
  },
  {
    name: "America/Indiana/Vevay"
  },
  {
    name: "America/Indiana/Vincennes"
  },
  {
    name: "America/Indiana/Winamac"
  },
  {
    name: "America/Indianapolis"
  },
  {
    name: "America/Inuvik"
  },
  {
    name: "America/Iqaluit"
  },
  {
    name: "America/Jamaica"
  },
  {
    name: "America/Jujuy"
  },
  {
    name: "America/Juneau"
  },
  {
    name: "America/Kentucky/Louisville"
  },
  {
    name: "America/Kentucky/Monticello"
  },
  {
    name: "America/Knox_IN"
  },
  {
    name: "America/Kralendijk"
  },
  {
    name: "America/La_Paz"
  },
  {
    name: "America/Lima"
  },
  {
    name: "America/Los_Angeles"
  },
  {
    name: "America/Louisville"
  },
  {
    name: "America/Lower_Princes"
  },
  {
    name: "America/Maceio"
  },
  {
    name: "America/Managua"
  },
  {
    name: "America/Manaus"
  },
  {
    name: "America/Marigot"
  },
  {
    name: "America/Martinique"
  },
  {
    name: "America/Matamoros"
  },
  {
    name: "America/Mazatlan"
  },
  {
    name: "America/Mendoza"
  },
  {
    name: "America/Menominee"
  },
  {
    name: "America/Merida"
  },
  {
    name: "America/Metlakatla"
  },
  {
    name: "America/Mexico_City"
  },
  {
    name: "America/Miquelon"
  },
  {
    name: "America/Moncton"
  },
  {
    name: "America/Monterrey"
  },
  {
    name: "America/Montevideo"
  },
  {
    name: "America/Montreal"
  },
  {
    name: "America/Montserrat"
  },
  {
    name: "America/Nassau"
  },
  {
    name: "America/New_York"
  },
  {
    name: "America/Nipigon"
  },
  {
    name: "America/Nome"
  },
  {
    name: "America/Noronha"
  },
  {
    name: "America/North_Dakota/Beulah"
  },
  {
    name: "America/North_Dakota/Center"
  },
  {
    name: "America/North_Dakota/New_Salem"
  },
  {
    name: "America/Nuuk"
  },
  {
    name: "America/Ojinaga"
  },
  {
    name: "America/Panama"
  },
  {
    name: "America/Pangnirtung"
  },
  {
    name: "America/Paramaribo"
  },
  {
    name: "America/Phoenix"
  },
  {
    name: "America/Port-au-Prince"
  },
  {
    name: "America/Port_of_Spain"
  },
  {
    name: "America/Porto_Acre"
  },
  {
    name: "America/Porto_Velho"
  },
  {
    name: "America/Puerto_Rico"
  },
  {
    name: "America/Punta_Arenas"
  },
  {
    name: "America/Rainy_River"
  },
  {
    name: "America/Rankin_Inlet"
  },
  {
    name: "America/Recife"
  },
  {
    name: "America/Regina"
  },
  {
    name: "America/Resolute"
  },
  {
    name: "America/Rio_Branco"
  },
  {
    name: "America/Rosario"
  },
  {
    name: "America/Santa_Isabel"
  },
  {
    name: "America/Santarem"
  },
  {
    name: "America/Santiago"
  },
  {
    name: "America/Santo_Domingo"
  },
  {
    name: "America/Sao_Paulo"
  },
  {
    name: "America/Scoresbysund"
  },
  {
    name: "America/Shiprock"
  },
  {
    name: "America/Sitka"
  },
  {
    name: "America/St_Barthelemy"
  },
  {
    name: "America/St_Johns"
  },
  {
    name: "America/St_Kitts"
  },
  {
    name: "America/St_Lucia"
  },
  {
    name: "America/St_Thomas"
  },
  {
    name: "America/St_Vincent"
  },
  {
    name: "America/Swift_Current"
  },
  {
    name: "America/Tegucigalpa"
  },
  {
    name: "America/Thule"
  },
  {
    name: "America/Thunder_Bay"
  },
  {
    name: "America/Tijuana"
  },
  {
    name: "America/Toronto"
  },
  {
    name: "America/Tortola"
  },
  {
    name: "America/Vancouver"
  },
  {
    name: "America/Virgin"
  },
  {
    name: "America/Whitehorse"
  },
  {
    name: "America/Winnipeg"
  },
  {
    name: "America/Yakutat"
  },
  {
    name: "America/Yellowknife"
  },
  {
    name: "Antarctica/Casey"
  },
  {
    name: "Antarctica/Davis"
  },
  {
    name: "Antarctica/DumontDUrville"
  },
  {
    name: "Antarctica/Macquarie"
  },
  {
    name: "Antarctica/Mawson"
  },
  {
    name: "Antarctica/McMurdo"
  },
  {
    name: "Antarctica/Palmer"
  },
  {
    name: "Antarctica/Rothera"
  },
  {
    name: "Antarctica/South_Pole"
  },
  {
    name: "Antarctica/Syowa"
  },
  {
    name: "Antarctica/Troll"
  },
  {
    name: "Antarctica/Vostok"
  },
  {
    name: "Arctic/Longyearbyen"
  },
  {
    name: "Asia/Aden"
  },
  {
    name: "Asia/Almaty"
  },
  {
    name: "Asia/Amman"
  },
  {
    name: "Asia/Anadyr"
  },
  {
    name: "Asia/Aqtau"
  },
  {
    name: "Asia/Aqtobe"
  },
  {
    name: "Asia/Ashgabat"
  },
  {
    name: "Asia/Ashkhabad"
  },
  {
    name: "Asia/Atyrau"
  },
  {
    name: "Asia/Baghdad"
  },
  {
    name: "Asia/Bahrain"
  },
  {
    name: "Asia/Baku"
  },
  {
    name: "Asia/Bangkok"
  },
  {
    name: "Asia/Barnaul"
  },
  {
    name: "Asia/Beirut"
  },
  {
    name: "Asia/Bishkek"
  },
  {
    name: "Asia/Brunei"
  },
  {
    name: "Asia/Calcutta"
  },
  {
    name: "Asia/Chita"
  },
  {
    name: "Asia/Choibalsan"
  },
  {
    name: "Asia/Chongqing"
  },
  {
    name: "Asia/Chungking"
  },
  {
    name: "Asia/Colombo"
  },
  {
    name: "Asia/Dacca"
  },
  {
    name: "Asia/Damascus"
  },
  {
    name: "Asia/Dhaka"
  },
  {
    name: "Asia/Dili"
  },
  {
    name: "Asia/Dubai"
  },
  {
    name: "Asia/Dushanbe"
  },
  {
    name: "Asia/Famagusta"
  },
  {
    name: "Asia/Gaza"
  },
  {
    name: "Asia/Harbin"
  },
  {
    name: "Asia/Hebron"
  },
  {
    name: "Asia/Ho_Chi_Minh"
  },
  {
    name: "Asia/Hong_Kong"
  },
  {
    name: "Asia/Hovd"
  },
  {
    name: "Asia/Irkutsk"
  },
  {
    name: "Asia/Istanbul"
  },
  {
    name: "Asia/Jakarta"
  },
  {
    name: "Asia/Jayapura"
  },
  {
    name: "Asia/Jerusalem"
  },
  {
    name: "Asia/Kabul"
  },
  {
    name: "Asia/Kamchatka"
  },
  {
    name: "Asia/Karachi"
  },
  {
    name: "Asia/Kashgar"
  },
  {
    name: "Asia/Kathmandu"
  },
  {
    name: "Asia/Katmandu"
  },
  {
    name: "Asia/Khandyga"
  },
  {
    name: "Asia/Kolkata"
  },
  {
    name: "Asia/Krasnoyarsk"
  },
  {
    name: "Asia/Kuala_Lumpur"
  },
  {
    name: "Asia/Kuching"
  },
  {
    name: "Asia/Kuwait"
  },
  {
    name: "Asia/Macao"
  },
  {
    name: "Asia/Macau"
  },
  {
    name: "Asia/Magadan"
  },
  {
    name: "Asia/Makassar"
  },
  {
    name: "Asia/Manila"
  },
  {
    name: "Asia/Muscat"
  },
  {
    name: "Asia/Nicosia"
  },
  {
    name: "Asia/Novokuznetsk"
  },
  {
    name: "Asia/Novosibirsk"
  },
  {
    name: "Asia/Omsk"
  },
  {
    name: "Asia/Oral"
  },
  {
    name: "Asia/Phnom_Penh"
  },
  {
    name: "Asia/Pontianak"
  },
  {
    name: "Asia/Pyongyang"
  },
  {
    name: "Asia/Qatar"
  },
  {
    name: "Asia/Qostanay"
  },
  {
    name: "Asia/Qyzylorda"
  },
  {
    name: "Asia/Rangoon"
  },
  {
    name: "Asia/Riyadh"
  },
  {
    name: "Asia/Saigon"
  },
  {
    name: "Asia/Sakhalin"
  },
  {
    name: "Asia/Samarkand"
  },
  {
    name: "Asia/Seoul"
  },
  {
    name: "Asia/Shanghai"
  },
  {
    name: "Asia/Singapore"
  },
  {
    name: "Asia/Srednekolymsk"
  },
  {
    name: "Asia/Taipei"
  },
  {
    name: "Asia/Tashkent"
  },
  {
    name: "Asia/Tbilisi"
  },
  {
    name: "Asia/Tehran"
  },
  {
    name: "Asia/Tel_Aviv"
  },
  {
    name: "Asia/Thimbu"
  },
  {
    name: "Asia/Thimphu"
  },
  {
    name: "Asia/Tokyo"
  },
  {
    name: "Asia/Tomsk"
  },
  {
    name: "Asia/Ujung_Pandang"
  },
  {
    name: "Asia/Ulaanbaatar"
  },
  {
    name: "Asia/Ulan_Bator"
  },
  {
    name: "Asia/Urumqi"
  },
  {
    name: "Asia/Ust-Nera"
  },
  {
    name: "Asia/Vientiane"
  },
  {
    name: "Asia/Vladivostok"
  },
  {
    name: "Asia/Yakutsk"
  },
  {
    name: "Asia/Yangon"
  },
  {
    name: "Asia/Yekaterinburg"
  },
  {
    name: "Asia/Yerevan"
  },
  {
    name: "Atlantic/Azores"
  },
  {
    name: "Atlantic/Bermuda"
  },
  {
    name: "Atlantic/Canary"
  },
  {
    name: "Atlantic/Cape_Verde"
  },
  {
    name: "Atlantic/Faeroe"
  },
  {
    name: "Atlantic/Faroe"
  },
  {
    name: "Atlantic/Jan_Mayen"
  },
  {
    name: "Atlantic/Madeira"
  },
  {
    name: "Atlantic/Reykjavik"
  },
  {
    name: "Atlantic/South_Georgia"
  },
  {
    name: "Atlantic/St_Helena"
  },
  {
    name: "Atlantic/Stanley"
  },
  {
    name: "Australia/ACT"
  },
  {
    name: "Australia/Adelaide"
  },
  {
    name: "Australia/Brisbane"
  },
  {
    name: "Australia/Broken_Hill"
  },
  {
    name: "Australia/Canberra"
  },
  {
    name: "Australia/Currie"
  },
  {
    name: "Australia/Darwin"
  },
  {
    name: "Australia/Eucla"
  },
  {
    name: "Australia/Hobart"
  },
  {
    name: "Australia/LHI"
  },
  {
    name: "Australia/Lindeman"
  },
  {
    name: "Australia/Lord_Howe"
  },
  {
    name: "Australia/Melbourne"
  },
  {
    name: "Australia/NSW"
  },
  {
    name: "Australia/North"
  },
  {
    name: "Australia/Perth"
  },
  {
    name: "Australia/Queensland"
  },
  {
    name: "Australia/South"
  },
  {
    name: "Australia/Sydney"
  },
  {
    name: "Australia/Tasmania"
  },
  {
    name: "Australia/Victoria"
  },
  {
    name: "Australia/West"
  },
  {
    name: "Australia/Yancowinna"
  },
  {
    name: "Brazil/Acre"
  },
  {
    name: "Brazil/DeNoronha"
  },
  {
    name: "Brazil/East"
  },
  {
    name: "Brazil/West"
  },
  {
    name: "CET"
  },
  {
    name: "CST6CDT"
  },
  {
    name: "Canada/Atlantic"
  },
  {
    name: "Canada/Central"
  },
  {
    name: "Canada/Eastern"
  },
  {
    name: "Canada/Mountain"
  },
  {
    name: "Canada/Newfoundland"
  },
  {
    name: "Canada/Pacific"
  },
  {
    name: "Canada/Saskatchewan"
  },
  {
    name: "Canada/Yukon"
  },
  {
    name: "Chile/Continental"
  },
  {
    name: "Chile/EasterIsland"
  },
  {
    name: "Cuba"
  },
  {
    name: "EET"
  },
  {
    name: "EST"
  },
  {
    name: "EST5EDT"
  },
  {
    name: "Egypt"
  },
  {
    name: "Eire"
  },
  {
    name: "Etc/GMT"
  },
  {
    name: "Etc/GMT+0"
  },
  {
    name: "Etc/GMT+1"
  },
  {
    name: "Etc/GMT+10"
  },
  {
    name: "Etc/GMT+11"
  },
  {
    name: "Etc/GMT+12"
  },
  {
    name: "Etc/GMT+2"
  },
  {
    name: "Etc/GMT+3"
  },
  {
    name: "Etc/GMT+4"
  },
  {
    name: "Etc/GMT+5"
  },
  {
    name: "Etc/GMT+6"
  },
  {
    name: "Etc/GMT+7"
  },
  {
    name: "Etc/GMT+8"
  },
  {
    name: "Etc/GMT+9"
  },
  {
    name: "Etc/GMT-0"
  },
  {
    name: "Etc/GMT-1"
  },
  {
    name: "Etc/GMT-10"
  },
  {
    name: "Etc/GMT-11"
  },
  {
    name: "Etc/GMT-12"
  },
  {
    name: "Etc/GMT-13"
  },
  {
    name: "Etc/GMT-14"
  },
  {
    name: "Etc/GMT-2"
  },
  {
    name: "Etc/GMT-3"
  },
  {
    name: "Etc/GMT-4"
  },
  {
    name: "Etc/GMT-5"
  },
  {
    name: "Etc/GMT-6"
  },
  {
    name: "Etc/GMT-7"
  },
  {
    name: "Etc/GMT-8"
  },
  {
    name: "Etc/GMT-9"
  },
  {
    name: "Etc/GMT0"
  },
  {
    name: "Etc/Greenwich"
  },
  {
    name: "Etc/UCT"
  },
  {
    name: "Etc/UTC"
  },
  {
    name: "Etc/Universal"
  },
  {
    name: "Etc/Zulu"
  },
  {
    name: "Europe/Amsterdam"
  },
  {
    name: "Europe/Andorra"
  },
  {
    name: "Europe/Astrakhan"
  },
  {
    name: "Europe/Athens"
  },
  {
    name: "Europe/Belfast"
  },
  {
    name: "Europe/Belgrade"
  },
  {
    name: "Europe/Berlin"
  },
  {
    name: "Europe/Bratislava"
  },
  {
    name: "Europe/Brussels"
  },
  {
    name: "Europe/Bucharest"
  },
  {
    name: "Europe/Budapest"
  },
  {
    name: "Europe/Busingen"
  },
  {
    name: "Europe/Chisinau"
  },
  {
    name: "Europe/Copenhagen"
  },
  {
    name: "Europe/Dublin"
  },
  {
    name: "Europe/Gibraltar"
  },
  {
    name: "Europe/Guernsey"
  },
  {
    name: "Europe/Helsinki"
  },
  {
    name: "Europe/Isle_of_Man"
  },
  {
    name: "Europe/Istanbul"
  },
  {
    name: "Europe/Jersey"
  },
  {
    name: "Europe/Kaliningrad"
  },
  {
    name: "Europe/Kiev"
  },
  {
    name: "Europe/Kirov"
  },
  {
    name: "Europe/Kyiv"
  },
  {
    name: "Europe/Lisbon"
  },
  {
    name: "Europe/Ljubljana"
  },
  {
    name: "Europe/London"
  },
  {
    name: "Europe/Luxembourg"
  },
  {
    name: "Europe/Madrid"
  },
  {
    name: "Europe/Malta"
  },
  {
    name: "Europe/Mariehamn"
  },
  {
    name: "Europe/Minsk"
  },
  {
    name: "Europe/Monaco"
  },
  {
    name: "Europe/Moscow"
  },
  {
    name: "Europe/Nicosia"
  },
  {
    name: "Europe/Oslo"
  },
  {
    name: "Europe/Paris"
  },
  {
    name: "Europe/Podgorica"
  },
  {
    name: "Europe/Prague"
  },
  {
    name: "Europe/Riga"
  },
  {
    name: "Europe/Rome"
  },
  {
    name: "Europe/Samara"
  },
  {
    name: "Europe/San_Marino"
  },
  {
    name: "Europe/Sarajevo"
  },
  {
    name: "Europe/Saratov"
  },
  {
    name: "Europe/Simferopol"
  },
  {
    name: "Europe/Skopje"
  },
  {
    name: "Europe/Sofia"
  },
  {
    name: "Europe/Stockholm"
  },
  {
    name: "Europe/Tallinn"
  },
  {
    name: "Europe/Tirane"
  },
  {
    name: "Europe/Tiraspol"
  },
  {
    name: "Europe/Ulyanovsk"
  },
  {
    name: "Europe/Uzhgorod"
  },
  {
    name: "Europe/Vaduz"
  },
  {
    name: "Europe/Vatican"
  },
  {
    name: "Europe/Vienna"
  },
  {
    name: "Europe/Vilnius"
  },
  {
    name: "Europe/Volgograd"
  },
  {
    name: "Europe/Warsaw"
  },
  {
    name: "Europe/Zagreb"
  },
  {
    name: "Europe/Zaporozhye"
  },
  {
    name: "Europe/Zurich"
  },
  {
    name: "Factory"
  },
  {
    name: "GB"
  },
  {
    name: "GB-Eire"
  },
  {
    name: "GMT"
  },
  {
    name: "GMT+0"
  },
  {
    name: "GMT-0"
  },
  {
    name: "GMT0"
  },
  {
    name: "Greenwich"
  },
  {
    name: "HST"
  },
  {
    name: "Hongkong"
  },
  {
    name: "Iceland"
  },
  {
    name: "Indian/Antananarivo"
  },
  {
    name: "Indian/Chagos"
  },
  {
    name: "Indian/Christmas"
  },
  {
    name: "Indian/Cocos"
  },
  {
    name: "Indian/Comoro"
  },
  {
    name: "Indian/Kerguelen"
  },
  {
    name: "Indian/Mahe"
  },
  {
    name: "Indian/Maldives"
  },
  {
    name: "Indian/Mauritius"
  },
  {
    name: "Indian/Mayotte"
  },
  {
    name: "Indian/Reunion"
  },
  {
    name: "Iran"
  },
  {
    name: "Israel"
  },
  {
    name: "Jamaica"
  },
  {
    name: "Japan"
  },
  {
    name: "Kwajalein"
  },
  {
    name: "Libya"
  },
  {
    name: "MET"
  },
  {
    name: "MST"
  },
  {
    name: "MST7MDT"
  },
  {
    name: "Mexico/BajaNorte"
  },
  {
    name: "Mexico/BajaSur"
  },
  {
    name: "Mexico/General"
  },
  {
    name: "NZ"
  },
  {
    name: "NZ-CHAT"
  },
  {
    name: "Navajo"
  },
  {
    name: "PRC"
  },
  {
    name: "PST8PDT"
  },
  {
    name: "Pacific/Apia"
  },
  {
    name: "Pacific/Auckland"
  },
  {
    name: "Pacific/Bougainville"
  },
  {
    name: "Pacific/Chatham"
  },
  {
    name: "Pacific/Chuuk"
  },
  {
    name: "Pacific/Easter"
  },
  {
    name: "Pacific/Efate"
  },
  {
    name: "Pacific/Enderbury"
  },
  {
    name: "Pacific/Fakaofo"
  },
  {
    name: "Pacific/Fiji"
  },
  {
    name: "Pacific/Funafuti"
  },
  {
    name: "Pacific/Galapagos"
  },
  {
    name: "Pacific/Gambier"
  },
  {
    name: "Pacific/Guadalcanal"
  },
  {
    name: "Pacific/Guam"
  },
  {
    name: "Pacific/Honolulu"
  },
  {
    name: "Pacific/Johnston"
  },
  {
    name: "Pacific/Kanton"
  },
  {
    name: "Pacific/Kiritimati"
  },
  {
    name: "Pacific/Kosrae"
  },
  {
    name: "Pacific/Kwajalein"
  },
  {
    name: "Pacific/Majuro"
  },
  {
    name: "Pacific/Marquesas"
  },
  {
    name: "Pacific/Midway"
  },
  {
    name: "Pacific/Nauru"
  },
  {
    name: "Pacific/Niue"
  },
  {
    name: "Pacific/Norfolk"
  },
  {
    name: "Pacific/Noumea"
  },
  {
    name: "Pacific/Pago_Pago"
  },
  {
    name: "Pacific/Palau"
  },
  {
    name: "Pacific/Pitcairn"
  },
  {
    name: "Pacific/Pohnpei"
  },
  {
    name: "Pacific/Ponape"
  },
  {
    name: "Pacific/Port_Moresby"
  },
  {
    name: "Pacific/Rarotonga"
  },
  {
    name: "Pacific/Saipan"
  },
  {
    name: "Pacific/Samoa"
  },
  {
    name: "Pacific/Tahiti"
  },
  {
    name: "Pacific/Tarawa"
  },
  {
    name: "Pacific/Tongatapu"
  },
  {
    name: "Pacific/Truk"
  },
  {
    name: "Pacific/Wake"
  },
  {
    name: "Pacific/Wallis"
  },
  {
    name: "Pacific/Yap"
  },
  {
    name: "Poland"
  },
  {
    name: "Portugal"
  },
  {
    name: "ROC"
  },
  {
    name: "ROK"
  },
  {
    name: "Singapore"
  },
  {
    name: "Turkey"
  },
  {
    name: "UCT"
  },
  {
    name: "US/Alaska"
  },
  {
    name: "US/Aleutian"
  },
  {
    name: "US/Arizona"
  },
  {
    name: "US/Central"
  },
  {
    name: "US/East-Indiana"
  },
  {
    name: "US/Eastern"
  },
  {
    name: "US/Hawaii"
  },
  {
    name: "US/Indiana-Starke"
  },
  {
    name: "US/Michigan"
  },
  {
    name: "US/Mountain"
  },
  {
    name: "US/Pacific"
  },
  {
    name: "US/Samoa"
  },
  {
    name: "UTC"
  },
  {
    name: "Universal"
  },
  {
    name: "W-SU"
  },
  {
    name: "WET"
  },
  {
    name: "Zulu"
  }
] as const;

/**
 * Normalized IANA timezone entries keyed by timezone identifier.
 *
 * **Example** (Look up a timezone entry by name)
 *
 * ```ts
 * import { TimezoneDataByName } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneDataByName["UTC"].name === "UTC")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneDataByName = {
  "Africa/Abidjan": {
    name: "Africa/Abidjan"
  },
  "Africa/Accra": {
    name: "Africa/Accra"
  },
  "Africa/Addis_Ababa": {
    name: "Africa/Addis_Ababa"
  },
  "Africa/Algiers": {
    name: "Africa/Algiers"
  },
  "Africa/Asmara": {
    name: "Africa/Asmara"
  },
  "Africa/Asmera": {
    name: "Africa/Asmera"
  },
  "Africa/Bamako": {
    name: "Africa/Bamako"
  },
  "Africa/Bangui": {
    name: "Africa/Bangui"
  },
  "Africa/Banjul": {
    name: "Africa/Banjul"
  },
  "Africa/Bissau": {
    name: "Africa/Bissau"
  },
  "Africa/Blantyre": {
    name: "Africa/Blantyre"
  },
  "Africa/Brazzaville": {
    name: "Africa/Brazzaville"
  },
  "Africa/Bujumbura": {
    name: "Africa/Bujumbura"
  },
  "Africa/Cairo": {
    name: "Africa/Cairo"
  },
  "Africa/Casablanca": {
    name: "Africa/Casablanca"
  },
  "Africa/Ceuta": {
    name: "Africa/Ceuta"
  },
  "Africa/Conakry": {
    name: "Africa/Conakry"
  },
  "Africa/Dakar": {
    name: "Africa/Dakar"
  },
  "Africa/Dar_es_Salaam": {
    name: "Africa/Dar_es_Salaam"
  },
  "Africa/Djibouti": {
    name: "Africa/Djibouti"
  },
  "Africa/Douala": {
    name: "Africa/Douala"
  },
  "Africa/El_Aaiun": {
    name: "Africa/El_Aaiun"
  },
  "Africa/Freetown": {
    name: "Africa/Freetown"
  },
  "Africa/Gaborone": {
    name: "Africa/Gaborone"
  },
  "Africa/Harare": {
    name: "Africa/Harare"
  },
  "Africa/Johannesburg": {
    name: "Africa/Johannesburg"
  },
  "Africa/Juba": {
    name: "Africa/Juba"
  },
  "Africa/Kampala": {
    name: "Africa/Kampala"
  },
  "Africa/Khartoum": {
    name: "Africa/Khartoum"
  },
  "Africa/Kigali": {
    name: "Africa/Kigali"
  },
  "Africa/Kinshasa": {
    name: "Africa/Kinshasa"
  },
  "Africa/Lagos": {
    name: "Africa/Lagos"
  },
  "Africa/Libreville": {
    name: "Africa/Libreville"
  },
  "Africa/Lome": {
    name: "Africa/Lome"
  },
  "Africa/Luanda": {
    name: "Africa/Luanda"
  },
  "Africa/Lubumbashi": {
    name: "Africa/Lubumbashi"
  },
  "Africa/Lusaka": {
    name: "Africa/Lusaka"
  },
  "Africa/Malabo": {
    name: "Africa/Malabo"
  },
  "Africa/Maputo": {
    name: "Africa/Maputo"
  },
  "Africa/Maseru": {
    name: "Africa/Maseru"
  },
  "Africa/Mbabane": {
    name: "Africa/Mbabane"
  },
  "Africa/Mogadishu": {
    name: "Africa/Mogadishu"
  },
  "Africa/Monrovia": {
    name: "Africa/Monrovia"
  },
  "Africa/Nairobi": {
    name: "Africa/Nairobi"
  },
  "Africa/Ndjamena": {
    name: "Africa/Ndjamena"
  },
  "Africa/Niamey": {
    name: "Africa/Niamey"
  },
  "Africa/Nouakchott": {
    name: "Africa/Nouakchott"
  },
  "Africa/Ouagadougou": {
    name: "Africa/Ouagadougou"
  },
  "Africa/Porto-Novo": {
    name: "Africa/Porto-Novo"
  },
  "Africa/Sao_Tome": {
    name: "Africa/Sao_Tome"
  },
  "Africa/Timbuktu": {
    name: "Africa/Timbuktu"
  },
  "Africa/Tripoli": {
    name: "Africa/Tripoli"
  },
  "Africa/Tunis": {
    name: "Africa/Tunis"
  },
  "Africa/Windhoek": {
    name: "Africa/Windhoek"
  },
  "America/Adak": {
    name: "America/Adak"
  },
  "America/Anchorage": {
    name: "America/Anchorage"
  },
  "America/Anguilla": {
    name: "America/Anguilla"
  },
  "America/Antigua": {
    name: "America/Antigua"
  },
  "America/Araguaina": {
    name: "America/Araguaina"
  },
  "America/Argentina/Buenos_Aires": {
    name: "America/Argentina/Buenos_Aires"
  },
  "America/Argentina/Catamarca": {
    name: "America/Argentina/Catamarca"
  },
  "America/Argentina/ComodRivadavia": {
    name: "America/Argentina/ComodRivadavia"
  },
  "America/Argentina/Cordoba": {
    name: "America/Argentina/Cordoba"
  },
  "America/Argentina/Jujuy": {
    name: "America/Argentina/Jujuy"
  },
  "America/Argentina/La_Rioja": {
    name: "America/Argentina/La_Rioja"
  },
  "America/Argentina/Mendoza": {
    name: "America/Argentina/Mendoza"
  },
  "America/Argentina/Rio_Gallegos": {
    name: "America/Argentina/Rio_Gallegos"
  },
  "America/Argentina/Salta": {
    name: "America/Argentina/Salta"
  },
  "America/Argentina/San_Juan": {
    name: "America/Argentina/San_Juan"
  },
  "America/Argentina/San_Luis": {
    name: "America/Argentina/San_Luis"
  },
  "America/Argentina/Tucuman": {
    name: "America/Argentina/Tucuman"
  },
  "America/Argentina/Ushuaia": {
    name: "America/Argentina/Ushuaia"
  },
  "America/Aruba": {
    name: "America/Aruba"
  },
  "America/Asuncion": {
    name: "America/Asuncion"
  },
  "America/Atikokan": {
    name: "America/Atikokan"
  },
  "America/Atka": {
    name: "America/Atka"
  },
  "America/Bahia": {
    name: "America/Bahia"
  },
  "America/Bahia_Banderas": {
    name: "America/Bahia_Banderas"
  },
  "America/Barbados": {
    name: "America/Barbados"
  },
  "America/Belem": {
    name: "America/Belem"
  },
  "America/Belize": {
    name: "America/Belize"
  },
  "America/Blanc-Sablon": {
    name: "America/Blanc-Sablon"
  },
  "America/Boa_Vista": {
    name: "America/Boa_Vista"
  },
  "America/Bogota": {
    name: "America/Bogota"
  },
  "America/Boise": {
    name: "America/Boise"
  },
  "America/Buenos_Aires": {
    name: "America/Buenos_Aires"
  },
  "America/Cambridge_Bay": {
    name: "America/Cambridge_Bay"
  },
  "America/Campo_Grande": {
    name: "America/Campo_Grande"
  },
  "America/Cancun": {
    name: "America/Cancun"
  },
  "America/Caracas": {
    name: "America/Caracas"
  },
  "America/Catamarca": {
    name: "America/Catamarca"
  },
  "America/Cayenne": {
    name: "America/Cayenne"
  },
  "America/Cayman": {
    name: "America/Cayman"
  },
  "America/Chicago": {
    name: "America/Chicago"
  },
  "America/Chihuahua": {
    name: "America/Chihuahua"
  },
  "America/Ciudad_Juarez": {
    name: "America/Ciudad_Juarez"
  },
  "America/Coral_Harbour": {
    name: "America/Coral_Harbour"
  },
  "America/Cordoba": {
    name: "America/Cordoba"
  },
  "America/Costa_Rica": {
    name: "America/Costa_Rica"
  },
  "America/Coyhaique": {
    name: "America/Coyhaique"
  },
  "America/Creston": {
    name: "America/Creston"
  },
  "America/Cuiaba": {
    name: "America/Cuiaba"
  },
  "America/Curacao": {
    name: "America/Curacao"
  },
  "America/Danmarkshavn": {
    name: "America/Danmarkshavn"
  },
  "America/Dawson": {
    name: "America/Dawson"
  },
  "America/Dawson_Creek": {
    name: "America/Dawson_Creek"
  },
  "America/Denver": {
    name: "America/Denver"
  },
  "America/Detroit": {
    name: "America/Detroit"
  },
  "America/Dominica": {
    name: "America/Dominica"
  },
  "America/Edmonton": {
    name: "America/Edmonton"
  },
  "America/Eirunepe": {
    name: "America/Eirunepe"
  },
  "America/El_Salvador": {
    name: "America/El_Salvador"
  },
  "America/Ensenada": {
    name: "America/Ensenada"
  },
  "America/Fort_Nelson": {
    name: "America/Fort_Nelson"
  },
  "America/Fort_Wayne": {
    name: "America/Fort_Wayne"
  },
  "America/Fortaleza": {
    name: "America/Fortaleza"
  },
  "America/Glace_Bay": {
    name: "America/Glace_Bay"
  },
  "America/Godthab": {
    name: "America/Godthab"
  },
  "America/Goose_Bay": {
    name: "America/Goose_Bay"
  },
  "America/Grand_Turk": {
    name: "America/Grand_Turk"
  },
  "America/Grenada": {
    name: "America/Grenada"
  },
  "America/Guadeloupe": {
    name: "America/Guadeloupe"
  },
  "America/Guatemala": {
    name: "America/Guatemala"
  },
  "America/Guayaquil": {
    name: "America/Guayaquil"
  },
  "America/Guyana": {
    name: "America/Guyana"
  },
  "America/Halifax": {
    name: "America/Halifax"
  },
  "America/Havana": {
    name: "America/Havana"
  },
  "America/Hermosillo": {
    name: "America/Hermosillo"
  },
  "America/Indiana/Indianapolis": {
    name: "America/Indiana/Indianapolis"
  },
  "America/Indiana/Knox": {
    name: "America/Indiana/Knox"
  },
  "America/Indiana/Marengo": {
    name: "America/Indiana/Marengo"
  },
  "America/Indiana/Petersburg": {
    name: "America/Indiana/Petersburg"
  },
  "America/Indiana/Tell_City": {
    name: "America/Indiana/Tell_City"
  },
  "America/Indiana/Vevay": {
    name: "America/Indiana/Vevay"
  },
  "America/Indiana/Vincennes": {
    name: "America/Indiana/Vincennes"
  },
  "America/Indiana/Winamac": {
    name: "America/Indiana/Winamac"
  },
  "America/Indianapolis": {
    name: "America/Indianapolis"
  },
  "America/Inuvik": {
    name: "America/Inuvik"
  },
  "America/Iqaluit": {
    name: "America/Iqaluit"
  },
  "America/Jamaica": {
    name: "America/Jamaica"
  },
  "America/Jujuy": {
    name: "America/Jujuy"
  },
  "America/Juneau": {
    name: "America/Juneau"
  },
  "America/Kentucky/Louisville": {
    name: "America/Kentucky/Louisville"
  },
  "America/Kentucky/Monticello": {
    name: "America/Kentucky/Monticello"
  },
  "America/Knox_IN": {
    name: "America/Knox_IN"
  },
  "America/Kralendijk": {
    name: "America/Kralendijk"
  },
  "America/La_Paz": {
    name: "America/La_Paz"
  },
  "America/Lima": {
    name: "America/Lima"
  },
  "America/Los_Angeles": {
    name: "America/Los_Angeles"
  },
  "America/Louisville": {
    name: "America/Louisville"
  },
  "America/Lower_Princes": {
    name: "America/Lower_Princes"
  },
  "America/Maceio": {
    name: "America/Maceio"
  },
  "America/Managua": {
    name: "America/Managua"
  },
  "America/Manaus": {
    name: "America/Manaus"
  },
  "America/Marigot": {
    name: "America/Marigot"
  },
  "America/Martinique": {
    name: "America/Martinique"
  },
  "America/Matamoros": {
    name: "America/Matamoros"
  },
  "America/Mazatlan": {
    name: "America/Mazatlan"
  },
  "America/Mendoza": {
    name: "America/Mendoza"
  },
  "America/Menominee": {
    name: "America/Menominee"
  },
  "America/Merida": {
    name: "America/Merida"
  },
  "America/Metlakatla": {
    name: "America/Metlakatla"
  },
  "America/Mexico_City": {
    name: "America/Mexico_City"
  },
  "America/Miquelon": {
    name: "America/Miquelon"
  },
  "America/Moncton": {
    name: "America/Moncton"
  },
  "America/Monterrey": {
    name: "America/Monterrey"
  },
  "America/Montevideo": {
    name: "America/Montevideo"
  },
  "America/Montreal": {
    name: "America/Montreal"
  },
  "America/Montserrat": {
    name: "America/Montserrat"
  },
  "America/Nassau": {
    name: "America/Nassau"
  },
  "America/New_York": {
    name: "America/New_York"
  },
  "America/Nipigon": {
    name: "America/Nipigon"
  },
  "America/Nome": {
    name: "America/Nome"
  },
  "America/Noronha": {
    name: "America/Noronha"
  },
  "America/North_Dakota/Beulah": {
    name: "America/North_Dakota/Beulah"
  },
  "America/North_Dakota/Center": {
    name: "America/North_Dakota/Center"
  },
  "America/North_Dakota/New_Salem": {
    name: "America/North_Dakota/New_Salem"
  },
  "America/Nuuk": {
    name: "America/Nuuk"
  },
  "America/Ojinaga": {
    name: "America/Ojinaga"
  },
  "America/Panama": {
    name: "America/Panama"
  },
  "America/Pangnirtung": {
    name: "America/Pangnirtung"
  },
  "America/Paramaribo": {
    name: "America/Paramaribo"
  },
  "America/Phoenix": {
    name: "America/Phoenix"
  },
  "America/Port-au-Prince": {
    name: "America/Port-au-Prince"
  },
  "America/Port_of_Spain": {
    name: "America/Port_of_Spain"
  },
  "America/Porto_Acre": {
    name: "America/Porto_Acre"
  },
  "America/Porto_Velho": {
    name: "America/Porto_Velho"
  },
  "America/Puerto_Rico": {
    name: "America/Puerto_Rico"
  },
  "America/Punta_Arenas": {
    name: "America/Punta_Arenas"
  },
  "America/Rainy_River": {
    name: "America/Rainy_River"
  },
  "America/Rankin_Inlet": {
    name: "America/Rankin_Inlet"
  },
  "America/Recife": {
    name: "America/Recife"
  },
  "America/Regina": {
    name: "America/Regina"
  },
  "America/Resolute": {
    name: "America/Resolute"
  },
  "America/Rio_Branco": {
    name: "America/Rio_Branco"
  },
  "America/Rosario": {
    name: "America/Rosario"
  },
  "America/Santa_Isabel": {
    name: "America/Santa_Isabel"
  },
  "America/Santarem": {
    name: "America/Santarem"
  },
  "America/Santiago": {
    name: "America/Santiago"
  },
  "America/Santo_Domingo": {
    name: "America/Santo_Domingo"
  },
  "America/Sao_Paulo": {
    name: "America/Sao_Paulo"
  },
  "America/Scoresbysund": {
    name: "America/Scoresbysund"
  },
  "America/Shiprock": {
    name: "America/Shiprock"
  },
  "America/Sitka": {
    name: "America/Sitka"
  },
  "America/St_Barthelemy": {
    name: "America/St_Barthelemy"
  },
  "America/St_Johns": {
    name: "America/St_Johns"
  },
  "America/St_Kitts": {
    name: "America/St_Kitts"
  },
  "America/St_Lucia": {
    name: "America/St_Lucia"
  },
  "America/St_Thomas": {
    name: "America/St_Thomas"
  },
  "America/St_Vincent": {
    name: "America/St_Vincent"
  },
  "America/Swift_Current": {
    name: "America/Swift_Current"
  },
  "America/Tegucigalpa": {
    name: "America/Tegucigalpa"
  },
  "America/Thule": {
    name: "America/Thule"
  },
  "America/Thunder_Bay": {
    name: "America/Thunder_Bay"
  },
  "America/Tijuana": {
    name: "America/Tijuana"
  },
  "America/Toronto": {
    name: "America/Toronto"
  },
  "America/Tortola": {
    name: "America/Tortola"
  },
  "America/Vancouver": {
    name: "America/Vancouver"
  },
  "America/Virgin": {
    name: "America/Virgin"
  },
  "America/Whitehorse": {
    name: "America/Whitehorse"
  },
  "America/Winnipeg": {
    name: "America/Winnipeg"
  },
  "America/Yakutat": {
    name: "America/Yakutat"
  },
  "America/Yellowknife": {
    name: "America/Yellowknife"
  },
  "Antarctica/Casey": {
    name: "Antarctica/Casey"
  },
  "Antarctica/Davis": {
    name: "Antarctica/Davis"
  },
  "Antarctica/DumontDUrville": {
    name: "Antarctica/DumontDUrville"
  },
  "Antarctica/Macquarie": {
    name: "Antarctica/Macquarie"
  },
  "Antarctica/Mawson": {
    name: "Antarctica/Mawson"
  },
  "Antarctica/McMurdo": {
    name: "Antarctica/McMurdo"
  },
  "Antarctica/Palmer": {
    name: "Antarctica/Palmer"
  },
  "Antarctica/Rothera": {
    name: "Antarctica/Rothera"
  },
  "Antarctica/South_Pole": {
    name: "Antarctica/South_Pole"
  },
  "Antarctica/Syowa": {
    name: "Antarctica/Syowa"
  },
  "Antarctica/Troll": {
    name: "Antarctica/Troll"
  },
  "Antarctica/Vostok": {
    name: "Antarctica/Vostok"
  },
  "Arctic/Longyearbyen": {
    name: "Arctic/Longyearbyen"
  },
  "Asia/Aden": {
    name: "Asia/Aden"
  },
  "Asia/Almaty": {
    name: "Asia/Almaty"
  },
  "Asia/Amman": {
    name: "Asia/Amman"
  },
  "Asia/Anadyr": {
    name: "Asia/Anadyr"
  },
  "Asia/Aqtau": {
    name: "Asia/Aqtau"
  },
  "Asia/Aqtobe": {
    name: "Asia/Aqtobe"
  },
  "Asia/Ashgabat": {
    name: "Asia/Ashgabat"
  },
  "Asia/Ashkhabad": {
    name: "Asia/Ashkhabad"
  },
  "Asia/Atyrau": {
    name: "Asia/Atyrau"
  },
  "Asia/Baghdad": {
    name: "Asia/Baghdad"
  },
  "Asia/Bahrain": {
    name: "Asia/Bahrain"
  },
  "Asia/Baku": {
    name: "Asia/Baku"
  },
  "Asia/Bangkok": {
    name: "Asia/Bangkok"
  },
  "Asia/Barnaul": {
    name: "Asia/Barnaul"
  },
  "Asia/Beirut": {
    name: "Asia/Beirut"
  },
  "Asia/Bishkek": {
    name: "Asia/Bishkek"
  },
  "Asia/Brunei": {
    name: "Asia/Brunei"
  },
  "Asia/Calcutta": {
    name: "Asia/Calcutta"
  },
  "Asia/Chita": {
    name: "Asia/Chita"
  },
  "Asia/Choibalsan": {
    name: "Asia/Choibalsan"
  },
  "Asia/Chongqing": {
    name: "Asia/Chongqing"
  },
  "Asia/Chungking": {
    name: "Asia/Chungking"
  },
  "Asia/Colombo": {
    name: "Asia/Colombo"
  },
  "Asia/Dacca": {
    name: "Asia/Dacca"
  },
  "Asia/Damascus": {
    name: "Asia/Damascus"
  },
  "Asia/Dhaka": {
    name: "Asia/Dhaka"
  },
  "Asia/Dili": {
    name: "Asia/Dili"
  },
  "Asia/Dubai": {
    name: "Asia/Dubai"
  },
  "Asia/Dushanbe": {
    name: "Asia/Dushanbe"
  },
  "Asia/Famagusta": {
    name: "Asia/Famagusta"
  },
  "Asia/Gaza": {
    name: "Asia/Gaza"
  },
  "Asia/Harbin": {
    name: "Asia/Harbin"
  },
  "Asia/Hebron": {
    name: "Asia/Hebron"
  },
  "Asia/Ho_Chi_Minh": {
    name: "Asia/Ho_Chi_Minh"
  },
  "Asia/Hong_Kong": {
    name: "Asia/Hong_Kong"
  },
  "Asia/Hovd": {
    name: "Asia/Hovd"
  },
  "Asia/Irkutsk": {
    name: "Asia/Irkutsk"
  },
  "Asia/Istanbul": {
    name: "Asia/Istanbul"
  },
  "Asia/Jakarta": {
    name: "Asia/Jakarta"
  },
  "Asia/Jayapura": {
    name: "Asia/Jayapura"
  },
  "Asia/Jerusalem": {
    name: "Asia/Jerusalem"
  },
  "Asia/Kabul": {
    name: "Asia/Kabul"
  },
  "Asia/Kamchatka": {
    name: "Asia/Kamchatka"
  },
  "Asia/Karachi": {
    name: "Asia/Karachi"
  },
  "Asia/Kashgar": {
    name: "Asia/Kashgar"
  },
  "Asia/Kathmandu": {
    name: "Asia/Kathmandu"
  },
  "Asia/Katmandu": {
    name: "Asia/Katmandu"
  },
  "Asia/Khandyga": {
    name: "Asia/Khandyga"
  },
  "Asia/Kolkata": {
    name: "Asia/Kolkata"
  },
  "Asia/Krasnoyarsk": {
    name: "Asia/Krasnoyarsk"
  },
  "Asia/Kuala_Lumpur": {
    name: "Asia/Kuala_Lumpur"
  },
  "Asia/Kuching": {
    name: "Asia/Kuching"
  },
  "Asia/Kuwait": {
    name: "Asia/Kuwait"
  },
  "Asia/Macao": {
    name: "Asia/Macao"
  },
  "Asia/Macau": {
    name: "Asia/Macau"
  },
  "Asia/Magadan": {
    name: "Asia/Magadan"
  },
  "Asia/Makassar": {
    name: "Asia/Makassar"
  },
  "Asia/Manila": {
    name: "Asia/Manila"
  },
  "Asia/Muscat": {
    name: "Asia/Muscat"
  },
  "Asia/Nicosia": {
    name: "Asia/Nicosia"
  },
  "Asia/Novokuznetsk": {
    name: "Asia/Novokuznetsk"
  },
  "Asia/Novosibirsk": {
    name: "Asia/Novosibirsk"
  },
  "Asia/Omsk": {
    name: "Asia/Omsk"
  },
  "Asia/Oral": {
    name: "Asia/Oral"
  },
  "Asia/Phnom_Penh": {
    name: "Asia/Phnom_Penh"
  },
  "Asia/Pontianak": {
    name: "Asia/Pontianak"
  },
  "Asia/Pyongyang": {
    name: "Asia/Pyongyang"
  },
  "Asia/Qatar": {
    name: "Asia/Qatar"
  },
  "Asia/Qostanay": {
    name: "Asia/Qostanay"
  },
  "Asia/Qyzylorda": {
    name: "Asia/Qyzylorda"
  },
  "Asia/Rangoon": {
    name: "Asia/Rangoon"
  },
  "Asia/Riyadh": {
    name: "Asia/Riyadh"
  },
  "Asia/Saigon": {
    name: "Asia/Saigon"
  },
  "Asia/Sakhalin": {
    name: "Asia/Sakhalin"
  },
  "Asia/Samarkand": {
    name: "Asia/Samarkand"
  },
  "Asia/Seoul": {
    name: "Asia/Seoul"
  },
  "Asia/Shanghai": {
    name: "Asia/Shanghai"
  },
  "Asia/Singapore": {
    name: "Asia/Singapore"
  },
  "Asia/Srednekolymsk": {
    name: "Asia/Srednekolymsk"
  },
  "Asia/Taipei": {
    name: "Asia/Taipei"
  },
  "Asia/Tashkent": {
    name: "Asia/Tashkent"
  },
  "Asia/Tbilisi": {
    name: "Asia/Tbilisi"
  },
  "Asia/Tehran": {
    name: "Asia/Tehran"
  },
  "Asia/Tel_Aviv": {
    name: "Asia/Tel_Aviv"
  },
  "Asia/Thimbu": {
    name: "Asia/Thimbu"
  },
  "Asia/Thimphu": {
    name: "Asia/Thimphu"
  },
  "Asia/Tokyo": {
    name: "Asia/Tokyo"
  },
  "Asia/Tomsk": {
    name: "Asia/Tomsk"
  },
  "Asia/Ujung_Pandang": {
    name: "Asia/Ujung_Pandang"
  },
  "Asia/Ulaanbaatar": {
    name: "Asia/Ulaanbaatar"
  },
  "Asia/Ulan_Bator": {
    name: "Asia/Ulan_Bator"
  },
  "Asia/Urumqi": {
    name: "Asia/Urumqi"
  },
  "Asia/Ust-Nera": {
    name: "Asia/Ust-Nera"
  },
  "Asia/Vientiane": {
    name: "Asia/Vientiane"
  },
  "Asia/Vladivostok": {
    name: "Asia/Vladivostok"
  },
  "Asia/Yakutsk": {
    name: "Asia/Yakutsk"
  },
  "Asia/Yangon": {
    name: "Asia/Yangon"
  },
  "Asia/Yekaterinburg": {
    name: "Asia/Yekaterinburg"
  },
  "Asia/Yerevan": {
    name: "Asia/Yerevan"
  },
  "Atlantic/Azores": {
    name: "Atlantic/Azores"
  },
  "Atlantic/Bermuda": {
    name: "Atlantic/Bermuda"
  },
  "Atlantic/Canary": {
    name: "Atlantic/Canary"
  },
  "Atlantic/Cape_Verde": {
    name: "Atlantic/Cape_Verde"
  },
  "Atlantic/Faeroe": {
    name: "Atlantic/Faeroe"
  },
  "Atlantic/Faroe": {
    name: "Atlantic/Faroe"
  },
  "Atlantic/Jan_Mayen": {
    name: "Atlantic/Jan_Mayen"
  },
  "Atlantic/Madeira": {
    name: "Atlantic/Madeira"
  },
  "Atlantic/Reykjavik": {
    name: "Atlantic/Reykjavik"
  },
  "Atlantic/South_Georgia": {
    name: "Atlantic/South_Georgia"
  },
  "Atlantic/St_Helena": {
    name: "Atlantic/St_Helena"
  },
  "Atlantic/Stanley": {
    name: "Atlantic/Stanley"
  },
  "Australia/ACT": {
    name: "Australia/ACT"
  },
  "Australia/Adelaide": {
    name: "Australia/Adelaide"
  },
  "Australia/Brisbane": {
    name: "Australia/Brisbane"
  },
  "Australia/Broken_Hill": {
    name: "Australia/Broken_Hill"
  },
  "Australia/Canberra": {
    name: "Australia/Canberra"
  },
  "Australia/Currie": {
    name: "Australia/Currie"
  },
  "Australia/Darwin": {
    name: "Australia/Darwin"
  },
  "Australia/Eucla": {
    name: "Australia/Eucla"
  },
  "Australia/Hobart": {
    name: "Australia/Hobart"
  },
  "Australia/LHI": {
    name: "Australia/LHI"
  },
  "Australia/Lindeman": {
    name: "Australia/Lindeman"
  },
  "Australia/Lord_Howe": {
    name: "Australia/Lord_Howe"
  },
  "Australia/Melbourne": {
    name: "Australia/Melbourne"
  },
  "Australia/NSW": {
    name: "Australia/NSW"
  },
  "Australia/North": {
    name: "Australia/North"
  },
  "Australia/Perth": {
    name: "Australia/Perth"
  },
  "Australia/Queensland": {
    name: "Australia/Queensland"
  },
  "Australia/South": {
    name: "Australia/South"
  },
  "Australia/Sydney": {
    name: "Australia/Sydney"
  },
  "Australia/Tasmania": {
    name: "Australia/Tasmania"
  },
  "Australia/Victoria": {
    name: "Australia/Victoria"
  },
  "Australia/West": {
    name: "Australia/West"
  },
  "Australia/Yancowinna": {
    name: "Australia/Yancowinna"
  },
  "Brazil/Acre": {
    name: "Brazil/Acre"
  },
  "Brazil/DeNoronha": {
    name: "Brazil/DeNoronha"
  },
  "Brazil/East": {
    name: "Brazil/East"
  },
  "Brazil/West": {
    name: "Brazil/West"
  },
  CET: {
    name: "CET"
  },
  CST6CDT: {
    name: "CST6CDT"
  },
  "Canada/Atlantic": {
    name: "Canada/Atlantic"
  },
  "Canada/Central": {
    name: "Canada/Central"
  },
  "Canada/Eastern": {
    name: "Canada/Eastern"
  },
  "Canada/Mountain": {
    name: "Canada/Mountain"
  },
  "Canada/Newfoundland": {
    name: "Canada/Newfoundland"
  },
  "Canada/Pacific": {
    name: "Canada/Pacific"
  },
  "Canada/Saskatchewan": {
    name: "Canada/Saskatchewan"
  },
  "Canada/Yukon": {
    name: "Canada/Yukon"
  },
  "Chile/Continental": {
    name: "Chile/Continental"
  },
  "Chile/EasterIsland": {
    name: "Chile/EasterIsland"
  },
  Cuba: {
    name: "Cuba"
  },
  EET: {
    name: "EET"
  },
  EST: {
    name: "EST"
  },
  EST5EDT: {
    name: "EST5EDT"
  },
  Egypt: {
    name: "Egypt"
  },
  Eire: {
    name: "Eire"
  },
  "Etc/GMT": {
    name: "Etc/GMT"
  },
  "Etc/GMT+0": {
    name: "Etc/GMT+0"
  },
  "Etc/GMT+1": {
    name: "Etc/GMT+1"
  },
  "Etc/GMT+10": {
    name: "Etc/GMT+10"
  },
  "Etc/GMT+11": {
    name: "Etc/GMT+11"
  },
  "Etc/GMT+12": {
    name: "Etc/GMT+12"
  },
  "Etc/GMT+2": {
    name: "Etc/GMT+2"
  },
  "Etc/GMT+3": {
    name: "Etc/GMT+3"
  },
  "Etc/GMT+4": {
    name: "Etc/GMT+4"
  },
  "Etc/GMT+5": {
    name: "Etc/GMT+5"
  },
  "Etc/GMT+6": {
    name: "Etc/GMT+6"
  },
  "Etc/GMT+7": {
    name: "Etc/GMT+7"
  },
  "Etc/GMT+8": {
    name: "Etc/GMT+8"
  },
  "Etc/GMT+9": {
    name: "Etc/GMT+9"
  },
  "Etc/GMT-0": {
    name: "Etc/GMT-0"
  },
  "Etc/GMT-1": {
    name: "Etc/GMT-1"
  },
  "Etc/GMT-10": {
    name: "Etc/GMT-10"
  },
  "Etc/GMT-11": {
    name: "Etc/GMT-11"
  },
  "Etc/GMT-12": {
    name: "Etc/GMT-12"
  },
  "Etc/GMT-13": {
    name: "Etc/GMT-13"
  },
  "Etc/GMT-14": {
    name: "Etc/GMT-14"
  },
  "Etc/GMT-2": {
    name: "Etc/GMT-2"
  },
  "Etc/GMT-3": {
    name: "Etc/GMT-3"
  },
  "Etc/GMT-4": {
    name: "Etc/GMT-4"
  },
  "Etc/GMT-5": {
    name: "Etc/GMT-5"
  },
  "Etc/GMT-6": {
    name: "Etc/GMT-6"
  },
  "Etc/GMT-7": {
    name: "Etc/GMT-7"
  },
  "Etc/GMT-8": {
    name: "Etc/GMT-8"
  },
  "Etc/GMT-9": {
    name: "Etc/GMT-9"
  },
  "Etc/GMT0": {
    name: "Etc/GMT0"
  },
  "Etc/Greenwich": {
    name: "Etc/Greenwich"
  },
  "Etc/UCT": {
    name: "Etc/UCT"
  },
  "Etc/UTC": {
    name: "Etc/UTC"
  },
  "Etc/Universal": {
    name: "Etc/Universal"
  },
  "Etc/Zulu": {
    name: "Etc/Zulu"
  },
  "Europe/Amsterdam": {
    name: "Europe/Amsterdam"
  },
  "Europe/Andorra": {
    name: "Europe/Andorra"
  },
  "Europe/Astrakhan": {
    name: "Europe/Astrakhan"
  },
  "Europe/Athens": {
    name: "Europe/Athens"
  },
  "Europe/Belfast": {
    name: "Europe/Belfast"
  },
  "Europe/Belgrade": {
    name: "Europe/Belgrade"
  },
  "Europe/Berlin": {
    name: "Europe/Berlin"
  },
  "Europe/Bratislava": {
    name: "Europe/Bratislava"
  },
  "Europe/Brussels": {
    name: "Europe/Brussels"
  },
  "Europe/Bucharest": {
    name: "Europe/Bucharest"
  },
  "Europe/Budapest": {
    name: "Europe/Budapest"
  },
  "Europe/Busingen": {
    name: "Europe/Busingen"
  },
  "Europe/Chisinau": {
    name: "Europe/Chisinau"
  },
  "Europe/Copenhagen": {
    name: "Europe/Copenhagen"
  },
  "Europe/Dublin": {
    name: "Europe/Dublin"
  },
  "Europe/Gibraltar": {
    name: "Europe/Gibraltar"
  },
  "Europe/Guernsey": {
    name: "Europe/Guernsey"
  },
  "Europe/Helsinki": {
    name: "Europe/Helsinki"
  },
  "Europe/Isle_of_Man": {
    name: "Europe/Isle_of_Man"
  },
  "Europe/Istanbul": {
    name: "Europe/Istanbul"
  },
  "Europe/Jersey": {
    name: "Europe/Jersey"
  },
  "Europe/Kaliningrad": {
    name: "Europe/Kaliningrad"
  },
  "Europe/Kiev": {
    name: "Europe/Kiev"
  },
  "Europe/Kirov": {
    name: "Europe/Kirov"
  },
  "Europe/Kyiv": {
    name: "Europe/Kyiv"
  },
  "Europe/Lisbon": {
    name: "Europe/Lisbon"
  },
  "Europe/Ljubljana": {
    name: "Europe/Ljubljana"
  },
  "Europe/London": {
    name: "Europe/London"
  },
  "Europe/Luxembourg": {
    name: "Europe/Luxembourg"
  },
  "Europe/Madrid": {
    name: "Europe/Madrid"
  },
  "Europe/Malta": {
    name: "Europe/Malta"
  },
  "Europe/Mariehamn": {
    name: "Europe/Mariehamn"
  },
  "Europe/Minsk": {
    name: "Europe/Minsk"
  },
  "Europe/Monaco": {
    name: "Europe/Monaco"
  },
  "Europe/Moscow": {
    name: "Europe/Moscow"
  },
  "Europe/Nicosia": {
    name: "Europe/Nicosia"
  },
  "Europe/Oslo": {
    name: "Europe/Oslo"
  },
  "Europe/Paris": {
    name: "Europe/Paris"
  },
  "Europe/Podgorica": {
    name: "Europe/Podgorica"
  },
  "Europe/Prague": {
    name: "Europe/Prague"
  },
  "Europe/Riga": {
    name: "Europe/Riga"
  },
  "Europe/Rome": {
    name: "Europe/Rome"
  },
  "Europe/Samara": {
    name: "Europe/Samara"
  },
  "Europe/San_Marino": {
    name: "Europe/San_Marino"
  },
  "Europe/Sarajevo": {
    name: "Europe/Sarajevo"
  },
  "Europe/Saratov": {
    name: "Europe/Saratov"
  },
  "Europe/Simferopol": {
    name: "Europe/Simferopol"
  },
  "Europe/Skopje": {
    name: "Europe/Skopje"
  },
  "Europe/Sofia": {
    name: "Europe/Sofia"
  },
  "Europe/Stockholm": {
    name: "Europe/Stockholm"
  },
  "Europe/Tallinn": {
    name: "Europe/Tallinn"
  },
  "Europe/Tirane": {
    name: "Europe/Tirane"
  },
  "Europe/Tiraspol": {
    name: "Europe/Tiraspol"
  },
  "Europe/Ulyanovsk": {
    name: "Europe/Ulyanovsk"
  },
  "Europe/Uzhgorod": {
    name: "Europe/Uzhgorod"
  },
  "Europe/Vaduz": {
    name: "Europe/Vaduz"
  },
  "Europe/Vatican": {
    name: "Europe/Vatican"
  },
  "Europe/Vienna": {
    name: "Europe/Vienna"
  },
  "Europe/Vilnius": {
    name: "Europe/Vilnius"
  },
  "Europe/Volgograd": {
    name: "Europe/Volgograd"
  },
  "Europe/Warsaw": {
    name: "Europe/Warsaw"
  },
  "Europe/Zagreb": {
    name: "Europe/Zagreb"
  },
  "Europe/Zaporozhye": {
    name: "Europe/Zaporozhye"
  },
  "Europe/Zurich": {
    name: "Europe/Zurich"
  },
  Factory: {
    name: "Factory"
  },
  GB: {
    name: "GB"
  },
  "GB-Eire": {
    name: "GB-Eire"
  },
  GMT: {
    name: "GMT"
  },
  "GMT+0": {
    name: "GMT+0"
  },
  "GMT-0": {
    name: "GMT-0"
  },
  GMT0: {
    name: "GMT0"
  },
  Greenwich: {
    name: "Greenwich"
  },
  HST: {
    name: "HST"
  },
  Hongkong: {
    name: "Hongkong"
  },
  Iceland: {
    name: "Iceland"
  },
  "Indian/Antananarivo": {
    name: "Indian/Antananarivo"
  },
  "Indian/Chagos": {
    name: "Indian/Chagos"
  },
  "Indian/Christmas": {
    name: "Indian/Christmas"
  },
  "Indian/Cocos": {
    name: "Indian/Cocos"
  },
  "Indian/Comoro": {
    name: "Indian/Comoro"
  },
  "Indian/Kerguelen": {
    name: "Indian/Kerguelen"
  },
  "Indian/Mahe": {
    name: "Indian/Mahe"
  },
  "Indian/Maldives": {
    name: "Indian/Maldives"
  },
  "Indian/Mauritius": {
    name: "Indian/Mauritius"
  },
  "Indian/Mayotte": {
    name: "Indian/Mayotte"
  },
  "Indian/Reunion": {
    name: "Indian/Reunion"
  },
  Iran: {
    name: "Iran"
  },
  Israel: {
    name: "Israel"
  },
  Jamaica: {
    name: "Jamaica"
  },
  Japan: {
    name: "Japan"
  },
  Kwajalein: {
    name: "Kwajalein"
  },
  Libya: {
    name: "Libya"
  },
  MET: {
    name: "MET"
  },
  MST: {
    name: "MST"
  },
  MST7MDT: {
    name: "MST7MDT"
  },
  "Mexico/BajaNorte": {
    name: "Mexico/BajaNorte"
  },
  "Mexico/BajaSur": {
    name: "Mexico/BajaSur"
  },
  "Mexico/General": {
    name: "Mexico/General"
  },
  NZ: {
    name: "NZ"
  },
  "NZ-CHAT": {
    name: "NZ-CHAT"
  },
  Navajo: {
    name: "Navajo"
  },
  PRC: {
    name: "PRC"
  },
  PST8PDT: {
    name: "PST8PDT"
  },
  "Pacific/Apia": {
    name: "Pacific/Apia"
  },
  "Pacific/Auckland": {
    name: "Pacific/Auckland"
  },
  "Pacific/Bougainville": {
    name: "Pacific/Bougainville"
  },
  "Pacific/Chatham": {
    name: "Pacific/Chatham"
  },
  "Pacific/Chuuk": {
    name: "Pacific/Chuuk"
  },
  "Pacific/Easter": {
    name: "Pacific/Easter"
  },
  "Pacific/Efate": {
    name: "Pacific/Efate"
  },
  "Pacific/Enderbury": {
    name: "Pacific/Enderbury"
  },
  "Pacific/Fakaofo": {
    name: "Pacific/Fakaofo"
  },
  "Pacific/Fiji": {
    name: "Pacific/Fiji"
  },
  "Pacific/Funafuti": {
    name: "Pacific/Funafuti"
  },
  "Pacific/Galapagos": {
    name: "Pacific/Galapagos"
  },
  "Pacific/Gambier": {
    name: "Pacific/Gambier"
  },
  "Pacific/Guadalcanal": {
    name: "Pacific/Guadalcanal"
  },
  "Pacific/Guam": {
    name: "Pacific/Guam"
  },
  "Pacific/Honolulu": {
    name: "Pacific/Honolulu"
  },
  "Pacific/Johnston": {
    name: "Pacific/Johnston"
  },
  "Pacific/Kanton": {
    name: "Pacific/Kanton"
  },
  "Pacific/Kiritimati": {
    name: "Pacific/Kiritimati"
  },
  "Pacific/Kosrae": {
    name: "Pacific/Kosrae"
  },
  "Pacific/Kwajalein": {
    name: "Pacific/Kwajalein"
  },
  "Pacific/Majuro": {
    name: "Pacific/Majuro"
  },
  "Pacific/Marquesas": {
    name: "Pacific/Marquesas"
  },
  "Pacific/Midway": {
    name: "Pacific/Midway"
  },
  "Pacific/Nauru": {
    name: "Pacific/Nauru"
  },
  "Pacific/Niue": {
    name: "Pacific/Niue"
  },
  "Pacific/Norfolk": {
    name: "Pacific/Norfolk"
  },
  "Pacific/Noumea": {
    name: "Pacific/Noumea"
  },
  "Pacific/Pago_Pago": {
    name: "Pacific/Pago_Pago"
  },
  "Pacific/Palau": {
    name: "Pacific/Palau"
  },
  "Pacific/Pitcairn": {
    name: "Pacific/Pitcairn"
  },
  "Pacific/Pohnpei": {
    name: "Pacific/Pohnpei"
  },
  "Pacific/Ponape": {
    name: "Pacific/Ponape"
  },
  "Pacific/Port_Moresby": {
    name: "Pacific/Port_Moresby"
  },
  "Pacific/Rarotonga": {
    name: "Pacific/Rarotonga"
  },
  "Pacific/Saipan": {
    name: "Pacific/Saipan"
  },
  "Pacific/Samoa": {
    name: "Pacific/Samoa"
  },
  "Pacific/Tahiti": {
    name: "Pacific/Tahiti"
  },
  "Pacific/Tarawa": {
    name: "Pacific/Tarawa"
  },
  "Pacific/Tongatapu": {
    name: "Pacific/Tongatapu"
  },
  "Pacific/Truk": {
    name: "Pacific/Truk"
  },
  "Pacific/Wake": {
    name: "Pacific/Wake"
  },
  "Pacific/Wallis": {
    name: "Pacific/Wallis"
  },
  "Pacific/Yap": {
    name: "Pacific/Yap"
  },
  Poland: {
    name: "Poland"
  },
  Portugal: {
    name: "Portugal"
  },
  ROC: {
    name: "ROC"
  },
  ROK: {
    name: "ROK"
  },
  Singapore: {
    name: "Singapore"
  },
  Turkey: {
    name: "Turkey"
  },
  UCT: {
    name: "UCT"
  },
  "US/Alaska": {
    name: "US/Alaska"
  },
  "US/Aleutian": {
    name: "US/Aleutian"
  },
  "US/Arizona": {
    name: "US/Arizona"
  },
  "US/Central": {
    name: "US/Central"
  },
  "US/East-Indiana": {
    name: "US/East-Indiana"
  },
  "US/Eastern": {
    name: "US/Eastern"
  },
  "US/Hawaii": {
    name: "US/Hawaii"
  },
  "US/Indiana-Starke": {
    name: "US/Indiana-Starke"
  },
  "US/Michigan": {
    name: "US/Michigan"
  },
  "US/Mountain": {
    name: "US/Mountain"
  },
  "US/Pacific": {
    name: "US/Pacific"
  },
  "US/Samoa": {
    name: "US/Samoa"
  },
  UTC: {
    name: "UTC"
  },
  Universal: {
    name: "Universal"
  },
  "W-SU": {
    name: "W-SU"
  },
  WET: {
    name: "WET"
  },
  Zulu: {
    name: "Zulu"
  }
} as const;

/**
 * IANA timezone identifier literals.
 *
 * **Example** (Check a timezone identifier literal)
 *
 * ```ts
 * import { TimezoneNameValues } from "@beep/data/generated/iana-timezones"
 *
 * console.assert(TimezoneNameValues.includes("UTC"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TimezoneNameValues = [
  "Africa/Abidjan",
  "Africa/Accra",
  "Africa/Addis_Ababa",
  "Africa/Algiers",
  "Africa/Asmara",
  "Africa/Asmera",
  "Africa/Bamako",
  "Africa/Bangui",
  "Africa/Banjul",
  "Africa/Bissau",
  "Africa/Blantyre",
  "Africa/Brazzaville",
  "Africa/Bujumbura",
  "Africa/Cairo",
  "Africa/Casablanca",
  "Africa/Ceuta",
  "Africa/Conakry",
  "Africa/Dakar",
  "Africa/Dar_es_Salaam",
  "Africa/Djibouti",
  "Africa/Douala",
  "Africa/El_Aaiun",
  "Africa/Freetown",
  "Africa/Gaborone",
  "Africa/Harare",
  "Africa/Johannesburg",
  "Africa/Juba",
  "Africa/Kampala",
  "Africa/Khartoum",
  "Africa/Kigali",
  "Africa/Kinshasa",
  "Africa/Lagos",
  "Africa/Libreville",
  "Africa/Lome",
  "Africa/Luanda",
  "Africa/Lubumbashi",
  "Africa/Lusaka",
  "Africa/Malabo",
  "Africa/Maputo",
  "Africa/Maseru",
  "Africa/Mbabane",
  "Africa/Mogadishu",
  "Africa/Monrovia",
  "Africa/Nairobi",
  "Africa/Ndjamena",
  "Africa/Niamey",
  "Africa/Nouakchott",
  "Africa/Ouagadougou",
  "Africa/Porto-Novo",
  "Africa/Sao_Tome",
  "Africa/Timbuktu",
  "Africa/Tripoli",
  "Africa/Tunis",
  "Africa/Windhoek",
  "America/Adak",
  "America/Anchorage",
  "America/Anguilla",
  "America/Antigua",
  "America/Araguaina",
  "America/Argentina/Buenos_Aires",
  "America/Argentina/Catamarca",
  "America/Argentina/ComodRivadavia",
  "America/Argentina/Cordoba",
  "America/Argentina/Jujuy",
  "America/Argentina/La_Rioja",
  "America/Argentina/Mendoza",
  "America/Argentina/Rio_Gallegos",
  "America/Argentina/Salta",
  "America/Argentina/San_Juan",
  "America/Argentina/San_Luis",
  "America/Argentina/Tucuman",
  "America/Argentina/Ushuaia",
  "America/Aruba",
  "America/Asuncion",
  "America/Atikokan",
  "America/Atka",
  "America/Bahia",
  "America/Bahia_Banderas",
  "America/Barbados",
  "America/Belem",
  "America/Belize",
  "America/Blanc-Sablon",
  "America/Boa_Vista",
  "America/Bogota",
  "America/Boise",
  "America/Buenos_Aires",
  "America/Cambridge_Bay",
  "America/Campo_Grande",
  "America/Cancun",
  "America/Caracas",
  "America/Catamarca",
  "America/Cayenne",
  "America/Cayman",
  "America/Chicago",
  "America/Chihuahua",
  "America/Ciudad_Juarez",
  "America/Coral_Harbour",
  "America/Cordoba",
  "America/Costa_Rica",
  "America/Coyhaique",
  "America/Creston",
  "America/Cuiaba",
  "America/Curacao",
  "America/Danmarkshavn",
  "America/Dawson",
  "America/Dawson_Creek",
  "America/Denver",
  "America/Detroit",
  "America/Dominica",
  "America/Edmonton",
  "America/Eirunepe",
  "America/El_Salvador",
  "America/Ensenada",
  "America/Fort_Nelson",
  "America/Fort_Wayne",
  "America/Fortaleza",
  "America/Glace_Bay",
  "America/Godthab",
  "America/Goose_Bay",
  "America/Grand_Turk",
  "America/Grenada",
  "America/Guadeloupe",
  "America/Guatemala",
  "America/Guayaquil",
  "America/Guyana",
  "America/Halifax",
  "America/Havana",
  "America/Hermosillo",
  "America/Indiana/Indianapolis",
  "America/Indiana/Knox",
  "America/Indiana/Marengo",
  "America/Indiana/Petersburg",
  "America/Indiana/Tell_City",
  "America/Indiana/Vevay",
  "America/Indiana/Vincennes",
  "America/Indiana/Winamac",
  "America/Indianapolis",
  "America/Inuvik",
  "America/Iqaluit",
  "America/Jamaica",
  "America/Jujuy",
  "America/Juneau",
  "America/Kentucky/Louisville",
  "America/Kentucky/Monticello",
  "America/Knox_IN",
  "America/Kralendijk",
  "America/La_Paz",
  "America/Lima",
  "America/Los_Angeles",
  "America/Louisville",
  "America/Lower_Princes",
  "America/Maceio",
  "America/Managua",
  "America/Manaus",
  "America/Marigot",
  "America/Martinique",
  "America/Matamoros",
  "America/Mazatlan",
  "America/Mendoza",
  "America/Menominee",
  "America/Merida",
  "America/Metlakatla",
  "America/Mexico_City",
  "America/Miquelon",
  "America/Moncton",
  "America/Monterrey",
  "America/Montevideo",
  "America/Montreal",
  "America/Montserrat",
  "America/Nassau",
  "America/New_York",
  "America/Nipigon",
  "America/Nome",
  "America/Noronha",
  "America/North_Dakota/Beulah",
  "America/North_Dakota/Center",
  "America/North_Dakota/New_Salem",
  "America/Nuuk",
  "America/Ojinaga",
  "America/Panama",
  "America/Pangnirtung",
  "America/Paramaribo",
  "America/Phoenix",
  "America/Port-au-Prince",
  "America/Port_of_Spain",
  "America/Porto_Acre",
  "America/Porto_Velho",
  "America/Puerto_Rico",
  "America/Punta_Arenas",
  "America/Rainy_River",
  "America/Rankin_Inlet",
  "America/Recife",
  "America/Regina",
  "America/Resolute",
  "America/Rio_Branco",
  "America/Rosario",
  "America/Santa_Isabel",
  "America/Santarem",
  "America/Santiago",
  "America/Santo_Domingo",
  "America/Sao_Paulo",
  "America/Scoresbysund",
  "America/Shiprock",
  "America/Sitka",
  "America/St_Barthelemy",
  "America/St_Johns",
  "America/St_Kitts",
  "America/St_Lucia",
  "America/St_Thomas",
  "America/St_Vincent",
  "America/Swift_Current",
  "America/Tegucigalpa",
  "America/Thule",
  "America/Thunder_Bay",
  "America/Tijuana",
  "America/Toronto",
  "America/Tortola",
  "America/Vancouver",
  "America/Virgin",
  "America/Whitehorse",
  "America/Winnipeg",
  "America/Yakutat",
  "America/Yellowknife",
  "Antarctica/Casey",
  "Antarctica/Davis",
  "Antarctica/DumontDUrville",
  "Antarctica/Macquarie",
  "Antarctica/Mawson",
  "Antarctica/McMurdo",
  "Antarctica/Palmer",
  "Antarctica/Rothera",
  "Antarctica/South_Pole",
  "Antarctica/Syowa",
  "Antarctica/Troll",
  "Antarctica/Vostok",
  "Arctic/Longyearbyen",
  "Asia/Aden",
  "Asia/Almaty",
  "Asia/Amman",
  "Asia/Anadyr",
  "Asia/Aqtau",
  "Asia/Aqtobe",
  "Asia/Ashgabat",
  "Asia/Ashkhabad",
  "Asia/Atyrau",
  "Asia/Baghdad",
  "Asia/Bahrain",
  "Asia/Baku",
  "Asia/Bangkok",
  "Asia/Barnaul",
  "Asia/Beirut",
  "Asia/Bishkek",
  "Asia/Brunei",
  "Asia/Calcutta",
  "Asia/Chita",
  "Asia/Choibalsan",
  "Asia/Chongqing",
  "Asia/Chungking",
  "Asia/Colombo",
  "Asia/Dacca",
  "Asia/Damascus",
  "Asia/Dhaka",
  "Asia/Dili",
  "Asia/Dubai",
  "Asia/Dushanbe",
  "Asia/Famagusta",
  "Asia/Gaza",
  "Asia/Harbin",
  "Asia/Hebron",
  "Asia/Ho_Chi_Minh",
  "Asia/Hong_Kong",
  "Asia/Hovd",
  "Asia/Irkutsk",
  "Asia/Istanbul",
  "Asia/Jakarta",
  "Asia/Jayapura",
  "Asia/Jerusalem",
  "Asia/Kabul",
  "Asia/Kamchatka",
  "Asia/Karachi",
  "Asia/Kashgar",
  "Asia/Kathmandu",
  "Asia/Katmandu",
  "Asia/Khandyga",
  "Asia/Kolkata",
  "Asia/Krasnoyarsk",
  "Asia/Kuala_Lumpur",
  "Asia/Kuching",
  "Asia/Kuwait",
  "Asia/Macao",
  "Asia/Macau",
  "Asia/Magadan",
  "Asia/Makassar",
  "Asia/Manila",
  "Asia/Muscat",
  "Asia/Nicosia",
  "Asia/Novokuznetsk",
  "Asia/Novosibirsk",
  "Asia/Omsk",
  "Asia/Oral",
  "Asia/Phnom_Penh",
  "Asia/Pontianak",
  "Asia/Pyongyang",
  "Asia/Qatar",
  "Asia/Qostanay",
  "Asia/Qyzylorda",
  "Asia/Rangoon",
  "Asia/Riyadh",
  "Asia/Saigon",
  "Asia/Sakhalin",
  "Asia/Samarkand",
  "Asia/Seoul",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Srednekolymsk",
  "Asia/Taipei",
  "Asia/Tashkent",
  "Asia/Tbilisi",
  "Asia/Tehran",
  "Asia/Tel_Aviv",
  "Asia/Thimbu",
  "Asia/Thimphu",
  "Asia/Tokyo",
  "Asia/Tomsk",
  "Asia/Ujung_Pandang",
  "Asia/Ulaanbaatar",
  "Asia/Ulan_Bator",
  "Asia/Urumqi",
  "Asia/Ust-Nera",
  "Asia/Vientiane",
  "Asia/Vladivostok",
  "Asia/Yakutsk",
  "Asia/Yangon",
  "Asia/Yekaterinburg",
  "Asia/Yerevan",
  "Atlantic/Azores",
  "Atlantic/Bermuda",
  "Atlantic/Canary",
  "Atlantic/Cape_Verde",
  "Atlantic/Faeroe",
  "Atlantic/Faroe",
  "Atlantic/Jan_Mayen",
  "Atlantic/Madeira",
  "Atlantic/Reykjavik",
  "Atlantic/South_Georgia",
  "Atlantic/St_Helena",
  "Atlantic/Stanley",
  "Australia/ACT",
  "Australia/Adelaide",
  "Australia/Brisbane",
  "Australia/Broken_Hill",
  "Australia/Canberra",
  "Australia/Currie",
  "Australia/Darwin",
  "Australia/Eucla",
  "Australia/Hobart",
  "Australia/LHI",
  "Australia/Lindeman",
  "Australia/Lord_Howe",
  "Australia/Melbourne",
  "Australia/NSW",
  "Australia/North",
  "Australia/Perth",
  "Australia/Queensland",
  "Australia/South",
  "Australia/Sydney",
  "Australia/Tasmania",
  "Australia/Victoria",
  "Australia/West",
  "Australia/Yancowinna",
  "Brazil/Acre",
  "Brazil/DeNoronha",
  "Brazil/East",
  "Brazil/West",
  "CET",
  "CST6CDT",
  "Canada/Atlantic",
  "Canada/Central",
  "Canada/Eastern",
  "Canada/Mountain",
  "Canada/Newfoundland",
  "Canada/Pacific",
  "Canada/Saskatchewan",
  "Canada/Yukon",
  "Chile/Continental",
  "Chile/EasterIsland",
  "Cuba",
  "EET",
  "EST",
  "EST5EDT",
  "Egypt",
  "Eire",
  "Etc/GMT",
  "Etc/GMT+0",
  "Etc/GMT+1",
  "Etc/GMT+10",
  "Etc/GMT+11",
  "Etc/GMT+12",
  "Etc/GMT+2",
  "Etc/GMT+3",
  "Etc/GMT+4",
  "Etc/GMT+5",
  "Etc/GMT+6",
  "Etc/GMT+7",
  "Etc/GMT+8",
  "Etc/GMT+9",
  "Etc/GMT-0",
  "Etc/GMT-1",
  "Etc/GMT-10",
  "Etc/GMT-11",
  "Etc/GMT-12",
  "Etc/GMT-13",
  "Etc/GMT-14",
  "Etc/GMT-2",
  "Etc/GMT-3",
  "Etc/GMT-4",
  "Etc/GMT-5",
  "Etc/GMT-6",
  "Etc/GMT-7",
  "Etc/GMT-8",
  "Etc/GMT-9",
  "Etc/GMT0",
  "Etc/Greenwich",
  "Etc/UCT",
  "Etc/UTC",
  "Etc/Universal",
  "Etc/Zulu",
  "Europe/Amsterdam",
  "Europe/Andorra",
  "Europe/Astrakhan",
  "Europe/Athens",
  "Europe/Belfast",
  "Europe/Belgrade",
  "Europe/Berlin",
  "Europe/Bratislava",
  "Europe/Brussels",
  "Europe/Bucharest",
  "Europe/Budapest",
  "Europe/Busingen",
  "Europe/Chisinau",
  "Europe/Copenhagen",
  "Europe/Dublin",
  "Europe/Gibraltar",
  "Europe/Guernsey",
  "Europe/Helsinki",
  "Europe/Isle_of_Man",
  "Europe/Istanbul",
  "Europe/Jersey",
  "Europe/Kaliningrad",
  "Europe/Kiev",
  "Europe/Kirov",
  "Europe/Kyiv",
  "Europe/Lisbon",
  "Europe/Ljubljana",
  "Europe/London",
  "Europe/Luxembourg",
  "Europe/Madrid",
  "Europe/Malta",
  "Europe/Mariehamn",
  "Europe/Minsk",
  "Europe/Monaco",
  "Europe/Moscow",
  "Europe/Nicosia",
  "Europe/Oslo",
  "Europe/Paris",
  "Europe/Podgorica",
  "Europe/Prague",
  "Europe/Riga",
  "Europe/Rome",
  "Europe/Samara",
  "Europe/San_Marino",
  "Europe/Sarajevo",
  "Europe/Saratov",
  "Europe/Simferopol",
  "Europe/Skopje",
  "Europe/Sofia",
  "Europe/Stockholm",
  "Europe/Tallinn",
  "Europe/Tirane",
  "Europe/Tiraspol",
  "Europe/Ulyanovsk",
  "Europe/Uzhgorod",
  "Europe/Vaduz",
  "Europe/Vatican",
  "Europe/Vienna",
  "Europe/Vilnius",
  "Europe/Volgograd",
  "Europe/Warsaw",
  "Europe/Zagreb",
  "Europe/Zaporozhye",
  "Europe/Zurich",
  "Factory",
  "GB",
  "GB-Eire",
  "GMT",
  "GMT+0",
  "GMT-0",
  "GMT0",
  "Greenwich",
  "HST",
  "Hongkong",
  "Iceland",
  "Indian/Antananarivo",
  "Indian/Chagos",
  "Indian/Christmas",
  "Indian/Cocos",
  "Indian/Comoro",
  "Indian/Kerguelen",
  "Indian/Mahe",
  "Indian/Maldives",
  "Indian/Mauritius",
  "Indian/Mayotte",
  "Indian/Reunion",
  "Iran",
  "Israel",
  "Jamaica",
  "Japan",
  "Kwajalein",
  "Libya",
  "MET",
  "MST",
  "MST7MDT",
  "Mexico/BajaNorte",
  "Mexico/BajaSur",
  "Mexico/General",
  "NZ",
  "NZ-CHAT",
  "Navajo",
  "PRC",
  "PST8PDT",
  "Pacific/Apia",
  "Pacific/Auckland",
  "Pacific/Bougainville",
  "Pacific/Chatham",
  "Pacific/Chuuk",
  "Pacific/Easter",
  "Pacific/Efate",
  "Pacific/Enderbury",
  "Pacific/Fakaofo",
  "Pacific/Fiji",
  "Pacific/Funafuti",
  "Pacific/Galapagos",
  "Pacific/Gambier",
  "Pacific/Guadalcanal",
  "Pacific/Guam",
  "Pacific/Honolulu",
  "Pacific/Johnston",
  "Pacific/Kanton",
  "Pacific/Kiritimati",
  "Pacific/Kosrae",
  "Pacific/Kwajalein",
  "Pacific/Majuro",
  "Pacific/Marquesas",
  "Pacific/Midway",
  "Pacific/Nauru",
  "Pacific/Niue",
  "Pacific/Norfolk",
  "Pacific/Noumea",
  "Pacific/Pago_Pago",
  "Pacific/Palau",
  "Pacific/Pitcairn",
  "Pacific/Pohnpei",
  "Pacific/Ponape",
  "Pacific/Port_Moresby",
  "Pacific/Rarotonga",
  "Pacific/Saipan",
  "Pacific/Samoa",
  "Pacific/Tahiti",
  "Pacific/Tarawa",
  "Pacific/Tongatapu",
  "Pacific/Truk",
  "Pacific/Wake",
  "Pacific/Wallis",
  "Pacific/Yap",
  "Poland",
  "Portugal",
  "ROC",
  "ROK",
  "Singapore",
  "Turkey",
  "UCT",
  "US/Alaska",
  "US/Aleutian",
  "US/Arizona",
  "US/Central",
  "US/East-Indiana",
  "US/Eastern",
  "US/Hawaii",
  "US/Indiana-Starke",
  "US/Michigan",
  "US/Mountain",
  "US/Pacific",
  "US/Samoa",
  "UTC",
  "Universal",
  "W-SU",
  "WET",
  "Zulu"
] as const;
