/*
 * What each champion brings to a game (D-145): what they are, with which damage, and how much healing,
 * shielding, crowd control and burst. Written by hand from the abilities, and 🧪: Data Dragon only gives
 * loose tags. A champion missing here counts as an ordinary fighter.
 */
export type ChampionClass = 'marksman' | 'mage' | 'assassin' | 'fighter' | 'tank' | 'enchanter';

export interface ChampionTraits {
  kind: ChampionClass;
  /** How their usual damage splits; adds up to 1. */
  physical: number;
  magic: number;
  trueDamage: number;
  /** The share of their damage that comes from basic attacks. */
  attacks: number;
  /** 0 to 1: how much of it they have, for themselves or their team. */
  heal: number;
  shield: number;
  crowdControl: number;
  burst: number;
  /** They jump on the back line. */
  dives: boolean;
}

const list = (names: string): readonly string[] => names.toLowerCase().split(/\s+/);
const set = (names: string) => new Set(list(names));

const CLASSES: Readonly<Record<ChampionClass, readonly string[]>> = {
  marksman: list(
    'Akshan Aphelios Ashe Caitlyn Corki Draven Ezreal Graves Jhin Jinx Kaisa Kalista Kindred KogMaw Lucian MissFortune Quinn Samira Senna Sivir Smolder Tristana Twitch Varus Vayne Xayah Yunara Zeri',
  ),
  mage: list(
    'Ahri Anivia Annie AurelionSol Aurora Azir Brand Cassiopeia Fiddlesticks Heimerdinger Hwei Karthus Kennen Lillia Lissandra Lux Malzahar Mel Morgana Neeko Orianna Rumble Ryze Seraphine Swain Syndra Taliyah Teemo TwistedFate Veigar Velkoz Vex Viktor Vladimir Xerath Ziggs Zoe Zyra',
  ),
  assassin: list(
    'Akali Diana Ekko Elise Evelynn Fizz Kassadin Katarina Khazix Leblanc Locke Naafiri Nidalee Nocturne Pyke Qiyana Rengar Shaco Talon Zed',
  ),
  fighter: list(
    'Aatrox Ambessa Belveth Briar Camille Darius Fiora Gangplank Garen Gnar Gragas Gwen Hecarim Illaoi Irelia JarvanIV Jax Jayce Kayle Kayn Kled LeeSin MasterYi MonkeyKing Mordekaiser Nasus Nilah Olaf Pantheon RekSai Renekton Riven Sett Shyvana Singed Sylas Trundle Tryndamere Udyr Urgot Vi Viego Volibear Warwick XinZhao Yasuo Yone Yorick Zaahen',
  ),
  tank: list(
    'Alistar Amumu Blitzcrank Braum Chogath DrMundo Galio KSante Leona Malphite Maokai Nautilus Nunu Ornn Poppy Rammus Rell Sejuani Shen Sion Skarner TahmKench Taric Thresh Zac',
  ),
  enchanter: list('Bard Ivern Janna Karma Lulu Milio Nami Rakan Renata Sona Soraka Yuumi Zilean'),
};
const CLASS_OF = new Map(
  Object.entries(CLASSES).flatMap(([kind, names]) => names.map((name) => [name, kind as ChampionClass])),
);

/** Mostly magic damage, and the ones whose build decides. The rest are physical. */
const MAGIC = set(
  'Ahri Akali Alistar Amumu Anivia Annie AurelionSol Aurora Azir Bard Blitzcrank Brand Braum Cassiopeia Chogath Diana Ekko Elise Evelynn Fiddlesticks Fizz Galio Gragas Gwen Heimerdinger Hwei Ivern Janna Karma Karthus Kassadin Katarina Kennen Leblanc Leona Lillia Lissandra Locke Lulu Lux Malphite Malzahar Maokai Mel Milio Mordekaiser Morgana Nami Nautilus Neeko Nidalee Nunu Orianna Rakan Rammus Rell Renata Rumble Ryze Sejuani Seraphine Singed Sona Soraka Swain Sylas Syndra Taliyah Taric Teemo Thresh TwistedFate Veigar Velkoz Vex Viktor Vladimir Xerath Yuumi Zac Ziggs Zilean Zoe Zyra',
);
const MIXED = set('Corki Jax Kaisa Kayle KogMaw Ornn Shyvana Skarner TahmKench Udyr Volibear Warwick');
const TRUE_DAMAGE: Readonly<Record<string, number>> = {
  ahri: 0.1,
  belveth: 0.15,
  camille: 0.2,
  chogath: 0.2,
  darius: 0.1,
  fiora: 0.2,
  garen: 0.15,
  gwen: 0.15,
  masteryi: 0.15,
  olaf: 0.1,
  sett: 0.1,
  smolder: 0.1,
  vayne: 0.25,
  velkoz: 0.25,
};

/** Shares of damage from basic attacks. */
const ATTACKS = { most: 0.8, half: 0.45, few: 0.1 } as const;
const ATTACKERS = set(
  'Akshan Aphelios Ashe Belveth Caitlyn Draven Graves Jinx Kalista Kayle Kindred KogMaw MasterYi Quinn Sivir Tristana Tryndamere Twitch Vayne Viego Yunara Zeri',
);
const HALF_ATTACKERS = set(
  'Briar Camille Fiora Gnar Gwen Illaoi Irelia Jax Jhin Kaisa Kled Lucian MissFortune Nasus Nilah Nocturne Olaf Rengar Samira Senna Sett Shaco Shyvana Smolder Teemo Trundle Udyr Varus Volibear Warwick Xayah XinZhao Yasuo Yone Yorick Zaahen',
);

/** Three levels of an ability to heal, shield, control or burst. What is in none has almost nothing. */
type Levels = readonly [high: ReadonlySet<string>, medium: ReadonlySet<string>, low: ReadonlySet<string>];
const LEVEL = [1, 0.6, 0.3] as const;
const levelIn = (levels: Levels, key: string): number => {
  const found = levels.findIndex((names) => names.has(key));
  return found < 0 ? 0 : (LEVEL[found] ?? 0);
};
const HEAL: Levels = [
  set('Aatrox Briar DrMundo Soraka Swain Sylas Vladimir Warwick Yuumi'),
  set('Belveth Fiddlesticks Fiora Illaoi Kayn Milio Nami Nasus Olaf Senna Sona Taric Trundle Volibear Zac'),
  set(
    'Ambessa Bard Chogath Darius Gangplank Gwen Hecarim Irelia Kayle Lillia Maokai MasterYi Morgana Nidalee Rakan RekSai Renekton Samira Seraphine Sett Tryndamere Udyr Viego XinZhao Zaahen',
  ),
];
const SHIELD: Levels = [
  set('Ivern Janna Karma Lulu Milio'),
  set('Mordekaiser Renata Seraphine Sett Shen Sion Sona TahmKench'),
  set(
    'Ambessa Annie Camille Diana Ekko Galio Garen JarvanIV KSante Kassadin LeeSin Lux Malphite Mel Morgana Nautilus Nilah Nunu Orianna Poppy Rakan Riven Rumble Skarner Taric Thresh Udyr Urgot Vi Viktor Volibear Yasuo Yone Yuumi',
  ),
];
const CROWD_CONTROL: Levels = [
  set(
    'Alistar Amumu Ashe Blitzcrank Braum Galio Leona Lissandra Malphite Malzahar Maokai Morgana Nautilus Ornn Rell Sejuani Skarner Thresh Zac',
  ),
  set(
    'Ahri Anivia Annie Bard Cassiopeia Chogath Elise Fiddlesticks Gnar Gragas Hecarim Heimerdinger Hwei Janna JarvanIV Jax KSante Kennen Lillia Lulu Lux MonkeyKing Mordekaiser Nami Neeko Nunu Orianna Pantheon Poppy Pyke Qiyana Rakan Rammus Renata Seraphine Sett Shen Sion Sona Swain Syndra TahmKench Taliyah Taric TwistedFate Urgot Veigar Vex Vi Warwick Xerath Zilean Zoe Zyra',
  ),
  set(
    'Aatrox Ambessa Aurora Azir Brand Briar Caitlyn Camille Darius Diana Ekko Evelynn Fiora Irelia Ivern Jhin Karma Kled Leblanc LeeSin Milio Nocturne Quinn RekSai Renekton Riven Singed Soraka Sylas Tristana Trundle Varus Vayne Velkoz Viego Viktor Volibear Xayah XinZhao Yasuo Yone Yorick Zaahen Ziggs',
  ),
];
const BURST: Levels = [
  set(
    'Akali Annie Diana Ekko Evelynn Fizz Kassadin Katarina Kayn Khazix Leblanc Locke Naafiri Qiyana Rengar Syndra Talon Veigar Vex Zed Zoe',
  ),
  set(
    'Ahri Aurora Camille Draven Elise Gragas Hecarim Hwei JarvanIV Jayce LeeSin Lissandra Lux Malphite Mel MonkeyKing Neeko Nidalee Nocturne Orianna Pantheon Pyke Riven Samira Shaco Sylas Velkoz Vi Viego Xerath',
  ),
  set(
    'Aatrox Amumu Brand Briar Caitlyn Darius Fiddlesticks Garen Graves Irelia Jhin Kaisa Kennen Kled Lucian MissFortune Olaf Renekton Tristana TwistedFate Viktor Yasuo Yone Zaahen Ziggs',
  ),
];
const DIVERS = set(
  'Akali Ambessa Belveth Briar Camille Diana Ekko Evelynn Fizz Hecarim Irelia JarvanIV Jax Kassadin Katarina Kayn Khazix Kled LeeSin Locke Malphite MasterYi MonkeyKing Naafiri Nocturne Pantheon Qiyana Rengar Sylas Talon Vi Viego Volibear Warwick XinZhao Yasuo Yone Zac Zaahen Zed',
);

/** Whether the champion is written here; the rest count as an ordinary fighter. */
export const isKnownChampion = (championKey: string): boolean => CLASS_OF.has(championKey.toLowerCase());

/** `championKey`: Data Dragon's key, in any case. */
export function championTraits(championKey: string): ChampionTraits {
  const key = championKey.toLowerCase();
  const trueDamage = TRUE_DAMAGE[key] ?? 0;
  const magic = (1 - trueDamage) * (MAGIC.has(key) ? 1 : MIXED.has(key) ? 0.5 : 0);
  return {
    kind: CLASS_OF.get(key) ?? 'fighter',
    physical: 1 - trueDamage - magic,
    magic,
    trueDamage,
    attacks: ATTACKERS.has(key) ? ATTACKS.most : HALF_ATTACKERS.has(key) ? ATTACKS.half : ATTACKS.few,
    heal: levelIn(HEAL, key),
    shield: levelIn(SHIELD, key),
    crowdControl: levelIn(CROWD_CONTROL, key),
    burst: levelIn(BURST, key),
    dives: DIVERS.has(key),
  };
}
