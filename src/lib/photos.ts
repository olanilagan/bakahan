// Photos used on the site. Our own farm photos have a "taken" month; the rest are from
// Wikimedia Commons, with the credit each license requires.
// Files live in public/images/photos/<key>-800.webp and <key>-1600.webp.
// All were colour-graded to the site palette (see docs/decisions.md). The Commons ones
// are therefore "modified"; CC BY-SA derivatives stay under the same license.
// scripts/photos/own.py prepares our own photos (crop, grade, no GPS data).
import type { Lang } from '../i18n/utils';

export interface CommonsPhoto {
  alt: Record<Lang, string>;
  author: string;
  license: string;
  licenseUrl?: string;
  source: string;
  place: string;
}

/** A photo taken by us. "taken" is YYYY-MM. */
export interface OwnPhoto {
  alt: Record<Lang, string>;
  taken: string;
}

export type Photo = CommonsPhoto | OwnPhoto;
export const isOwn = (p: Photo): p is OwnPhoto => 'taken' in p;
const own = (taken: string, en: string, fil: string): OwnPhoto => ({ taken, alt: { en, fil } });

export const PHOTOS = {
  'farm-cane': own('2025-01', 'Tall sugarcane under a wide cloudy sky', 'Matataas na tubo sa ilalim ng maulap na langit'),
  'farm-cane-clouds': own('2026-01', 'A sugarcane field beside a concrete road, with dark clouds above', 'Taniman ng tubo sa tabi ng sementadong daan, may maitim na ulap sa itaas'),
  'farm-layout': own('2026-06', 'A cleared field with sticks and string marking a corner', 'Nalinis na bukid na may patpat at taling nagmamarka ng kanto'),
  'farm-boards': own('2026-06', 'Workers setting wooden boards around a rectangle on the grass', 'Mga trabahador na naglalagay ng tabla sa palibot ng parihabang sukat sa damuhan'),
  'farm-plan': own('2026-06', 'A 3D drawing of a cattle pen with a roof over a long feed trough and a water trough on the short side', '3D na drowing ng kural na may bubong sa ibabaw ng mahabang pakainan at inuman sa maikling gilid'),
  'farm-silo-walls': own('2026-07', 'Hollow block silo walls and the first pen posts at the edge of a field', 'Mga pader ng silo na hollow blocks at mga unang poste ng kural sa gilid ng bukid'),
  'farm-pen-walls': own('2026-08', 'Low block walls and steel posts of an unfinished cattle pen', 'Mababang pader at mga posteng bakal ng kural na hindi pa tapos'),
  'farm-corn-damage': own('2026-08', 'A young corn plant with ragged holes eaten in its leaves', 'Batang mais na butas-butas ang dahon dahil sa kinain ng uod'),
  'farm-corn-field': own('2026-08', 'A green field of corn running back to a line of trees', 'Luntiang taniman ng mais hanggang sa hanay ng mga puno'),
  'farm-corn-height': own('2026-09', 'A hand holding a tape measure up against corn in tassel', 'Kamay na may hawak na metro sa tabi ng mais na may bulaklak na'),
  'farm-corn-ear': own('2026-09', 'An ear of corn with dark silk on the plant', 'Bunga ng mais na may maitim na buhok, nasa puno pa'),
  'farm-silo-lined': own('2026-09', 'A silo covered in plastic sheeting, held down by tyres, hollow blocks and sacks', 'Silo na may plastic na trapal, dinaganan ng gulong, hollow blocks at mga sako'),
  'farm-corn-truck': own('2026-09', 'A small truck piled high with whole green corn plants', 'Maliit na trak na punong-puno ng buong puno ng mais'),
  'farm-silo-filling': own('2026-09', 'Chopped corn flying from a chopper into a plastic-lined silo', 'Tinadtad na mais na lumilipad mula sa chopper papasok sa silong may plastic'),
  'farm-ploughed': own('2026-10', 'Freshly ploughed dark soil with people working at the far end', 'Bagong araro na maitim na lupa, may mga nagtatrabaho sa dulo'),
  'farm-floor-pour': own('2026-10', 'Workers pouring a concrete floor over steel bars, beside a long feed trough', 'Mga trabahador na nagbubuhos ng sementong sahig sa ibabaw ng bakal, sa tabi ng mahabang pakainan'),
  'farm-floor-done': own('2026-10', 'A new concrete pen floor with a grid of grooves pressed into it', 'Bagong sementong sahig ng kural na may mga guhit na parang parilya'),
  'farm-water-trough': own('2026-10', 'A water trough being built from hollow blocks along the side of the pen', 'Inuman na ginagawa mula sa hollow blocks sa gilid ng kural'),
  'farm-silage': own('2026-11', 'Yellow-brown chopped corn silage in an open sack', 'Manilaw-nilaw at kayumangging silage na mais sa bukas na sako'),
  'farm-choosing': own('2026-12', 'A light grey Brahman-type bull with a rope halter standing in a yard', 'Mapusyaw na abong toro na lahing Brahman, may taling lubid, nakatayo sa bakuran'),
  'farm-brahman': own('2026-12', 'Close view of a white Brahman-type bull with a hump, long ears and a red ear tag', 'Malapitang kuha ng puting toro na lahing Brahman na may umbok, mahabang tainga at pulang ear tag'),
  'farm-ear-tag': own('2026-12', 'Two white cattle with rope halters at a rail, one with a red ear tag', 'Dalawang puting baka na may taling lubid sa may harang, may pulang ear tag ang isa'),
  'farm-pen-morning': own('2026-12', 'The finished pen in early morning light, roofed along the feed trough', 'Ang tapos na kural sa umaga, may bubong sa tapat ng pakainan'),
  'farm-first-cattle': own('2026-12', 'Two cattle eating cut greens from the trough of a new pen', 'Dalawang bakang kumakain ng tinabas na damo sa pakainan ng bagong kural'),
  'farm-feeding': own('2026-12', 'Cattle lined up along a concrete trough filled with fresh cut greens', 'Mga bakang nakahanay sa sementong pakainan na puno ng sariwang damo'),
  'farm-drinking': own('2026-12', 'A blue plastic drum cut in half and filled with water at the end of the feed trough', 'Asul na plastic na drum na hinati at nilagyan ng tubig sa dulo ng pakainan'),
  'farm-shade': own('2026-12', 'Cattle lying in the shade of a net and a metal roof', 'Mga bakang nakahiga sa lilim ng net at yerong bubong'),
  'farm-resting': own('2026-12', 'A young white bull lying down inside the feed trough', 'Batang puting toro na nakahiga sa loob ng pakainan'),
  'farm-chopping': own('2026-12', 'Two green choppers in front of a silo filled with chopped corn', 'Dalawang berdeng chopper sa harap ng silong puno ng tinadtad na mais'),
  'farm-pen': own('2026-12', 'White Brahman-type cattle standing in an open concrete pen under a cloudy sky', 'Mga puting baka na lahing Brahman sa bukas na sementong kural, maulap ang langit'),
  'hero-brahman-lipa': {
    alt: { en: 'A white Brahman cow standing by a road near Lipa, Batangas, with green hills behind', fil: 'Isang puting Brahman na nakatayo sa tabi ng daan malapit sa Lipa, Batangas, may berdeng bundok sa likod' },
    author: 'Fiszi37',
    license: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Brahman_cattle_near_Lipa,_Batangas,_Philippines_(2025).jpg',
    place: 'Lipa, Batangas',
  },
  'farm-borongan': {
    alt: { en: 'A cow grazing on a small cattle farm among coconut trees', fil: 'Isang bakang nanginginain sa maliit na bakahan sa gitna ng mga niyog' },
    author: 'TheNuggeteer',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:A_cattle_farm_in_Borongan_City,_Eastern_Samar.jpg',
    place: 'Borongan City, Eastern Samar',
  },
  'cow-catanduanes': {
    alt: { en: 'A white cow resting on a grassy hill overlooking the sea', fil: 'Isang puting baka na nakahiga sa madamong burol na tanaw ang dagat' },
    author: 'Kris Fulgencio',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:A_cow_gazes_upon_the_scenery_at_Hiyop_Point,_Catanduanes.jpg',
    place: 'Hiyop Point, Catanduanes',
  },
  'brahman-taal': {
    alt: { en: 'Close-up of a Brahman-type cow with long drooping ears and a nose rope', fil: 'Malapitang kuha ng Brahman na baka na may mahahabang nakalaylay na tainga at lubid sa ilong' },
    author: 'André Oortgijs',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Cow_with_rope..Taal_Volcano,_Philippines_-_panoramio.jpg',
    place: 'Taal, Batangas',
  },
  'cow-bohol-tethered': {
    alt: { en: 'A white cow tethered to a coconut tree in tall grass', fil: 'Isang puting baka na nakatali sa puno ng niyog sa gitna ng mataas na damo' },
    author: 'Øyvind Holmstad',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:White_cow_baka_at_Bohol_2017.jpg',
    place: 'Bohol',
  },
  'farmers-rice-straw': {
    alt: { en: 'Two farmers spreading rice straw in a wet paddy field', fil: 'Dalawang magsasaka na nagkakalat ng dayami sa basang palayan' },
    author: 'IRRI Images',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Rice_farmers_at_work_in_the_Philippines.jpg',
    place: 'Laguna',
  },
  'brahman-drinking': {
    alt: { en: 'A grey Brahman bull drinking from a water trough', fil: 'Isang kulay-abong Brahman na toro na umiinom sa painuman' },
    author: 'Jim Bendon',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Brahman_bull_1_(15103719455).jpg',
    place: 'Western Australia',
  },
  'brahman-bulls-paddock': {
    alt: { en: 'A stockman standing among a group of Brahman bulls in a paddock', fil: 'Isang tagapag-alaga na nakatayo sa gitna ng grupo ng Brahman na toro sa pastulan' },
    author: 'Cgoodwin',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Brahman_bulls.jpg',
    place: 'Northern Territory, Australia',
  },
  'kabakahan-arch': {
    alt: { en: 'The Kabakahan Festival arch over a street in Padre Garcia, Batangas', fil: 'Ang arko ng Kabakahan Festival sa isang kalye sa Padre Garcia, Batangas' },
    author: 'Ralff Nestor Nacor',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:Kabakahan_Festival_2024_Arch,_Padre_Garcia,_Batangas,_Aug_2025.jpg',
    place: 'Padre Garcia, Batangas',
  },
  'farmer-bohol': {
    alt: { en: 'A farmer standing on a dike between green rice fields', fil: 'Isang magsasaka na nakatayo sa pilapil sa gitna ng berdeng palayan' },
    author: 'Øyvind Holmstad',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source: 'https://commons.wikimedia.org/wiki/File:A_farmer_woman_in_the_middle_of_her_rice_fields_in_Bohol_-_Philippines.jpg',
    place: 'Bohol',
  },
  'native-cow': {
    alt: { en: 'A reddish-brown Philippine native cow lying on grass', fil: 'Isang mapulang-kayumangging katutubong baka na nakahiga sa damo' },
    author: 'pinay06',
    license: 'CC BY 2.5',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.5/',
    source: 'https://commons.wikimedia.org/wiki/File:Baka_(Filipino_breed_of_cow)_resting_(2004).jpg',
    place: 'Philippines',
  },
  'brahman-grey-bull': {
    alt: { en: 'A grey Brahman bull with a large hump, standing in a pen', fil: 'Isang kulay-abong Brahman na toro na may malaking umbok, nakatayo sa kural' },
    author: 'CSIRO',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    source: 'https://commons.wikimedia.org/wiki/File:CSIRO_ScienceImage_2643_A_Brahman_Bull.jpg',
    place: 'Australia',
  },
  'maize-silage': {
    alt: { en: 'A handful of chopped corn silage', fil: 'Isang dakot ng tinadtad na corn silage' },
    author: 'Tractorboy60',
    license: 'Public domain',
    source: 'https://commons.wikimedia.org/wiki/File:Maize_silage.JPG',
    place: 'United Kingdom',
  },
} satisfies Record<string, Photo>;

export type PhotoKey = keyof typeof PHOTOS;

/** Cover photo for each guide (by slug). */
export const GUIDE_COVERS: Record<string, PhotoKey> = {
  'getting-started': 'farm-boards',
  breeds: 'farm-brahman',
  fattening: 'farm-pen',
  feeding: 'farm-feeding',
  health: 'brahman-drinking',
  business: 'farm-pen-morning',
  markets: 'kabakahan-arch',
  support: 'farmer-bohol',
  paiwi: 'cow-bohol-tethered',
  housing: 'farm-floor-pour',
  weighing: 'farm-resting',
  silage: 'farm-silo-filling',
  'forage-planting': 'farm-corn-field',
  'heat-stress': 'farm-shade',
  records: 'farm-ear-tag',
  transport: 'brahman-bulls-paddock',
  typhoon: 'farm-cane',
  breeding: 'brahman-taal',
  'calf-care': 'native-cow',
  manure: 'farm-ploughed',
  'buying-feeder-cattle': 'farm-choosing',
  'water-supply': 'farm-drinking',
  'dry-season-feeding': 'farm-chopping',
  'quarantine-new-animals': 'farm-first-cattle',
  'choosing-a-bull': 'brahman-grey-bull',
  'cattle-under-coconut': 'farm-borongan',
  'meat-inspection': 'hero-brahman-lipa',
  'livestock-insurance': 'cow-catanduanes',
};

export function photoSrc(key: PhotoKey, width: 800 | 1600 = 800): string {
  return `/images/photos/${key}-${width}.webp`;
}
