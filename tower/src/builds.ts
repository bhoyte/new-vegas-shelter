// Canonical Fallout: New Vegas SPECIAL, Trait, Skill & Perk Packages for the 12 Wasteland Signs.
//
// Anti-cookie-cutter design:
//   - Every Wasteland Sign defines a temperament + SPECIAL center-of-gravity, NOT a single weapon class.
//   - Each Sign has 3 distinct Callings/Aspects (36 curated builds total) spanning different weapons & roles.
//   - SPECIAL starts on the canonical 40-point FNV budget (matching vault.ts) with deterministic zero-sum
//     organic variance per charId, then applies real FNV Trait effects and the real FNV starting skill formula:
//       skill = 2 + 2 * SPECIAL[governing] + ceil(L / 2) + (tagged ? 15 : 0) + traitMod + levelGrowth
//   - Every Trait & Perk EditorID is verified directly against FalloutNV.esm (Steam 1.4.0.525).

import { getSign, signFor, type SignId } from "./persona.ts";

export type SpecialKey = "S" | "P" | "E" | "C" | "I" | "A" | "L";
export type SpecialBlock = Record<SpecialKey, number>;

export const SPECIAL_KEYS: SpecialKey[] = ["S", "P", "E", "C", "I", "A", "L"];
export const SPECIAL_AV: Record<SpecialKey, string> = {
  S: "Strength",
  P: "Perception",
  E: "Endurance",
  C: "Charisma",
  I: "Intelligence",
  A: "Agility",
  L: "Luck",
};

export type SkillId =
  | "Guns"
  | "EnergyWeapons"
  | "MeleeWeapons"
  | "Unarmed"
  | "Explosives"
  | "Sneak"
  | "Medicine"
  | "Repair"
  | "Science"
  | "Speech"
  | "Barter"
  | "Lockpick"
  | "Survival";

export const SKILL_IDS: SkillId[] = [
  "Guns", "EnergyWeapons", "MeleeWeapons", "Unarmed", "Explosives",
  "Sneak", "Medicine", "Repair", "Science", "Speech", "Barter", "Lockpick", "Survival",
];

/** Real Fallout: New Vegas governing SPECIAL attribute for each of the 13 skills. */
export const SKILL_STAT: Record<SkillId, SpecialKey> = {
  Guns: "A",
  EnergyWeapons: "P",
  MeleeWeapons: "S",
  Unarmed: "E",
  Explosives: "P",
  Sneak: "A",
  Medicine: "I",
  Repair: "I",
  Science: "I",
  Speech: "C",
  Barter: "C",
  Lockpick: "P",
  Survival: "E",
};

export const COMBAT_SKILLS: SkillId[] = ["Guns", "EnergyWeapons", "MeleeWeapons", "Unarmed", "Explosives"];
export const NON_COMBAT_SKILLS: SkillId[] = ["Medicine", "Repair", "Science", "Speech", "Barter"];

export interface TraitDef {
  /** Exact FalloutNV.esm PERK (trait) EditorID. */
  editorId: string;
  name: string;
  effect: string;
  specialMod?: Partial<SpecialBlock>;
  skillMod?: Partial<Record<SkillId, number>>;
}

/** Verified canonical FalloutNV.esm traits (all 10 playable base-game traits). */
export const FNV_TRAITS: Record<string, TraitDef> = {
  BuiltToDestroy: {
    editorId: "BuiltToDestroy",
    name: "Built to Destroy",
    effect: "+3% crit chance, weapons degrade 15% faster",
  },
  FastShot: {
    editorId: "FastShot",
    name: "Fast Shot",
    effect: "20% faster fire rate, 20% wider spread",
  },
  FourEyes: {
    editorId: "FourEyes",
    name: "Four Eyes",
    effect: "+2 PER with glasses, -1 base PER without",
  },
  GoodNatured: {
    editorId: "GoodNatured",
    name: "Good Natured",
    effect: "+5 Medicine/Repair/Science/Speech/Barter, -5 to all 5 combat skills",
    skillMod: {
      Medicine: 5, Repair: 5, Science: 5, Speech: 5, Barter: 5,
      Guns: -5, EnergyWeapons: -5, MeleeWeapons: -5, Unarmed: -5, Explosives: -5,
    },
  },
  HeavyHanded: {
    editorId: "HeavyHanded",
    name: "Heavy Handed",
    effect: "+20% melee/unarmed damage, -60% critical damage",
  },
  Kamikaze: {
    editorId: "Kamikaze",
    name: "Kamikaze",
    effect: "+10 Action Points, -2 Damage Threshold",
  },
  LooseCannon: {
    editorId: "LooseCannon",
    name: "Loose Cannon",
    effect: "30% faster thrown weapon speed, 25% shorter throw range",
  },
  SmallFrame: {
    editorId: "SmallFrame",
    name: "Small Frame",
    effect: "+1 Agility, limbs cripple 25% easier",
    specialMod: { A: 1 },
  },
  TriggerDiscipline: {
    editorId: "TriggerDiscipline",
    name: "Trigger Discipline",
    effect: "20% tighter accuracy, 20% slower fire rate",
  },
  WildWasteland: {
    editorId: "WildWasteland",
    name: "Wild Wasteland",
    effect: "Draws uncanny wasteland luck and strange omens",
  },
};

export interface PerkDef {
  /** Exact FalloutNV.esm PERK EditorID. */
  editorId: string;
  name: string;
  effect: string;
}

/** Verified canonical FalloutNV.esm perks used across the 36 Sign-Aspect packages. */
export const FNV_PERKS: Record<string, PerkDef> = {
  AdamantiumSkeleton: { editorId: "AdamantiumSkeleton", name: "Adamantium Skeleton", effect: "50% less limb damage" },
  BetterCriticals: { editorId: "BetterCriticals", name: "Better Criticals", effect: "+50% critical hit damage" },
  BloodyMess: { editorId: "BloodyMess", name: "Bloody Mess", effect: "+5% damage with all weapons" },
  CenterOfMass: { editorId: "CenterOfMass", name: "Center of Mass", effect: "+15% torso shot damage" },
  Commando: { editorId: "Commando", name: "Commando", effect: "+25% accuracy with two-handed weapons" },
  ConcentratedFire: { editorId: "ConcentratedFire", name: "Concentrated Fire", effect: "Follow-up shots on same target tighten aim" },
  Cowboy: { editorId: "Cowboy", name: "Cowboy", effect: "+25% damage with lever-actions, revolvers, dynamite & knives" },
  DemolitionExpert: { editorId: "DemolitionExpert", name: "Demolition Expert", effect: "+20% explosive damage" },
  FastMetabolism: { editorId: "FastMetabolism", name: "Fast Metabolism", effect: "+20% healing from Stimpaks" },
  Finesse: { editorId: "Finesse", name: "Finesse", effect: "+5% critical hit chance" },
  Gunslinger: { editorId: "Gunslinger", name: "Gunslinger", effect: "+25% accuracy with one-handed guns" },
  HandLoader: { editorId: "HandLoader", name: "Hand Loader", effect: "Hand-loaded high-pressure ammunition" },
  HeaveHo: { editorId: "HeaveHo", name: "Heave, Ho!", effect: "+50% thrown explosive velocity & range" },
  HitTheDeck: { editorId: "HitTheDeck", name: "Hit the Deck", effect: "+25 DT against explosives" },
  Hunter: { editorId: "Hunter", name: "Hunter", effect: "+75% critical damage against animals & mutated wildlife" },
  JuryRigging: { editorId: "JuryRigging", name: "Jury Rigging", effect: "Repairs any weapon or armor with scrap parts" },
  LaserCommander: { editorId: "LaserCommander", name: "Laser Commander", effect: "+15% damage & +10% crit chance with lasers" },
  LeadBelly: { editorId: "LeadBelly", name: "Lead Belly", effect: "50% less radiation from wasteland food & water" },
  LifeGiver: { editorId: "LifeGiver", name: "Life Giver", effect: "+30 maximum Health" },
  LightStep: { editorId: "LightStep", name: "Light Step", effect: "Never triggers floor traps or mines" },
  LivingAnatomy: { editorId: "LivingAnatomy", name: "Living Anatomy", effect: "+5% damage to humans and sees target HP/DT" },
  LongHaul: { editorId: "LongHaul", name: "Long Haul", effect: "Moves supplies across the Mojave without slowing down" },
  MathWrath: { editorId: "MathWrath", name: "Math Wrath", effect: "-10% Action Point cost" },
  Meltdown: { editorId: "Meltdown", name: "Meltdown", effect: "Energy kills erupt in a plasma corona" },
  MissFortunePerk: { editorId: "MissFortunePerk", name: "Miss Fortune", effect: "Uncanny strokes of survival luck in firefights" },
  MysteriousStranger: { editorId: "MysteriousStranger", name: "Mysterious Stranger", effect: "Long-shot rescues when the odds turn ugly" },
  NerdRage: { editorId: "NerdRage", name: "Nerd Rage!", effect: "+15 DT and STR 10 when below 20% HP" },
  NightPerson: { editorId: "NightPerson", name: "Night Person", effect: "+2 INT and +2 PER at night" },
  Ninja: { editorId: "Ninja", name: "Ninja", effect: "+15% melee/unarmed crit chance, +25% sneak criticals" },
  PackRat: { editorId: "PackRat", name: "Pack Rat", effect: "Carries twice the ammo & small gear" },
  PiercingStrike: { editorId: "PiercingStrike", name: "Piercing Strike", effect: "Melee & unarmed strikes negate 15 DT" },
  PlasmaSpaz: { editorId: "PlasmaSpaz", name: "Plasma Spaz", effect: "-20% AP cost on plasma weapons" },
  Pyromaniac: { editorId: "Pyromaniac", name: "Pyromaniac", effect: "+50% damage with fire weapons" },
  QuickDraw: { editorId: "QuickDraw", name: "Quick Draw", effect: "50% faster weapon draw & holster" },
  RadChild: { editorId: "RadChild", name: "Rad Child", effect: "Regenerates Health from radiation" },
  RadResistance: { editorId: "RadResistance", name: "Rad Resistance", effect: "+25% Radiation Resistance" },
  RapidReload: { editorId: "RapidReload", name: "Rapid Reload", effect: "25% faster weapon reloads" },
  RunNGun: { editorId: "RunNGun", name: "Run 'n Gun", effect: "50% tighter spread while moving with one-handed guns" },
  SetLasersForFunPerk: { editorId: "SetLasersForFunPerk", name: "Set Lasers for Fun", effect: "+2% crit chance with energy weapons" },
  ShotgunSurgeon: { editorId: "ShotgunSurgeon", name: "Shotgun Surgeon", effect: "Shotguns ignore 10 points of target DT" },
  SilentRunning: { editorId: "SilentRunning", name: "Silent Running", effect: "Running speed does not break stealth" },
  Slayer: { editorId: "Slayer", name: "Slayer", effect: "+30% melee & unarmed attack speed" },
  Sniper: { editorId: "Sniper", name: "Sniper", effect: "+25% headshot accuracy" },
  SplashDamage: { editorId: "SplashDamage", name: "Splash Damage", effect: "+25% explosive blast radius" },
  SprayAndPray: { editorId: "SprayAndPray", name: "Spray and Pray", effect: "75% less accidental damage to allies" },
  Stonewall: { editorId: "Stonewall", name: "Stonewall", effect: "+5 DT vs melee and immune to knockdown" },
  StrongBack: { editorId: "StrongBack", name: "Strong Back", effect: "+50 carry weight for heavy gear" },
  SuperSlam: { editorId: "SuperSlam", name: "Super Slam", effect: "Melee & unarmed attacks can knock foes down" },
  TheProfessional: { editorId: "TheProfessional", name: "The Professional", effect: "+20% sneak critical damage with pistols & SMGs" },
  Toughness: { editorId: "Toughness", name: "Toughness", effect: "+3 permanent Damage Threshold" },
  TravelLight: { editorId: "TravelLight", name: "Travel Light", effect: "+10% move speed in light or no armor" },
  UnstoppableForce: { editorId: "UnstoppableForce", name: "Unstoppable Force", effect: "4x damage through enemy melee blocks" },
  VigilantRecycler: { editorId: "VigilantRecycler", name: "Vigilant Recycler", effect: "Recovers & optimizes spent energy cells" },
  WeaponHandling: { editorId: "WeaponHandling", name: "Weapon Handling", effect: "-2 STR requirement on heavy weapons" },
};

export interface AspectPackage {
  id: string;
  name: string;
  flavor: string;
  /** Zero-sum shift relative to the sign's 40-point base SPECIAL. */
  specialShift: Partial<SpecialBlock>;
  /** 1-2 canonical FNV Trait EditorIDs from FNV_TRAITS. */
  traits: string[];
  /** 3 canonical FNV Tag Skills. */
  tagSkills: [SkillId, SkillId, SkillId];
  /** 3 canonical FNV Perk EditorIDs from FNV_PERKS (first 1-2 active at starter tier, 3rd at veteran). */
  perks: [string, string, string];
  /** Flavor weapon affinity hint (not a hard lock). */
  weaponsHint: string;
}

export interface SignBuildCatalog {
  sign: SignId;
  /** Canonical 40-point SPECIAL center for this sign. */
  baseSpecial: SpecialBlock;
  /** 3 non-cookie-cutter aspects spanning distinct combat & utility styles. */
  aspects: [AspectPackage, AspectPackage, AspectPackage];
}

export const SIGN_BUILDS: Record<SignId, SignBuildCatalog> = {
  deathclaw: {
    sign: "deathclaw",
    baseSpecial: { S: 7, P: 5, E: 7, C: 3, I: 4, A: 7, L: 7 },
    aspects: [
      {
        id: "apex_mauler",
        name: "Apex Mauler",
        flavor: "Closes the gap and shatters armor with bare iron.",
        specialShift: { S: 2, E: 1, P: -1, I: -1, L: -1 },
        traits: ["HeavyHanded", "Kamikaze"],
        tagSkills: ["Unarmed", "MeleeWeapons", "Survival"],
        perks: ["PiercingStrike", "Stonewall", "SuperSlam"],
        weaponsHint: "spiked knuckles, power fist, super sledge, machete",
      },
      {
        id: "bloodhound",
        name: "Bloodhound Stalker",
        flavor: "Silent territorial hunter that waits for one clean kill shot.",
        specialShift: { P: 2, A: 1, S: -2, E: -1 },
        traits: ["TriggerDiscipline", "BuiltToDestroy"],
        tagSkills: ["Guns", "Sneak", "Survival"],
        perks: ["Sniper", "BetterCriticals", "BloodyMess"],
        weaponsHint: "hunting rifle, anti-materiel rifle, marksman carbine",
      },
      {
        id: "wrecking_crew",
        name: "Wrecking Crew",
        flavor: "Marches straight through shrapnel and blasts cover to splinters.",
        specialShift: { E: 2, I: 1, A: -2, L: -1 },
        traits: ["LooseCannon", "BuiltToDestroy"],
        tagSkills: ["Explosives", "Guns", "Repair"],
        perks: ["Toughness", "SplashDamage", "HitTheDeck"],
        weaponsHint: "assault carbine, grenade rifle, riot shotgun",
      },
    ],
  },
  bighorner: {
    sign: "bighorner",
    baseSpecial: { S: 6, P: 5, E: 7, C: 6, I: 5, A: 5, L: 6 },
    aspects: [
      {
        id: "line_anchor",
        name: "Line Anchor",
        flavor: "Plants behind cover, lays steady fire, and patches up whoever bleeds.",
        specialShift: { E: 1, P: 1, A: -1, L: -1 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Guns", "Medicine", "Repair"],
        perks: ["Toughness", "RapidReload", "AdamantiumSkeleton"],
        weaponsHint: "service rifle, marksman carbine, battle rifle",
      },
      {
        id: "herd_breaker",
        name: "Herd Breaker",
        flavor: "Takes point with buckshot or steel so the rookies don't have to.",
        specialShift: { S: 2, E: 1, P: -1, C: -1, I: -1 },
        traits: ["HeavyHanded"],
        tagSkills: ["Guns", "MeleeWeapons", "Survival"],
        perks: ["ShotgunSurgeon", "Stonewall", "LifeGiver"],
        weaponsHint: "hunting shotgun, riot shotgun, rebar club",
      },
      {
        id: "field_shepherd",
        name: "Field Shepherd",
        flavor: "Calm squad medic directing fire with crisp laser precision.",
        specialShift: { C: 1, I: 2, S: -2, L: -1 },
        traits: ["GoodNatured", "TriggerDiscipline"],
        tagSkills: ["EnergyWeapons", "Medicine", "Speech"],
        perks: ["LaserCommander", "LivingAnatomy", "FastMetabolism"],
        weaponsHint: "laser rifle, tri-beam laser, plasma defender",
      },
    ],
  },
  radscorpion: {
    sign: "radscorpion",
    baseSpecial: { S: 6, P: 6, E: 8, C: 3, I: 6, A: 5, L: 6 },
    aspects: [
      {
        id: "carapace_bruiser",
        name: "Carapace Bruiser",
        flavor: "Thick-skinned rifleman hand-loading heavy rounds for payback.",
        specialShift: { S: 1, E: 1, C: -1, A: -1 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Guns", "Repair", "Survival"],
        perks: ["Toughness", "HandLoader", "AdamantiumSkeleton"],
        weaponsHint: "trail carbine, brush gun, .44 magnum",
      },
      {
        id: "venom_sapper",
        name: "Venom Sapper",
        flavor: "Plants mines, rigs traps, and lets the enemy step into their own mistake.",
        specialShift: { I: 2, P: 1, S: -2, L: -1 },
        traits: ["LooseCannon", "BuiltToDestroy"],
        tagSkills: ["Explosives", "Science", "Lockpick"],
        perks: ["DemolitionExpert", "HitTheDeck", "LightStep"],
        weaponsHint: "frag mines, dynamite, grenade launcher",
      },
      {
        id: "stinger_duelist",
        name: "Stinger Duelist",
        flavor: "Waits out the first volley, then answers with lethal plasma or magnum fire.",
        specialShift: { A: 2, L: 1, E: -2, I: -1 },
        traits: ["BuiltToDestroy"],
        tagSkills: ["EnergyWeapons", "Guns", "Medicine"],
        perks: ["PlasmaSpaz", "Finesse", "QuickDraw"],
        weaponsHint: "plasma rifle, multiplas rifle, ranger sequoia",
      },
    ],
  },
  cazador: {
    sign: "cazador",
    baseSpecial: { S: 4, P: 6, E: 5, C: 4, I: 5, A: 9, L: 7 },
    aspects: [
      {
        id: "swarm_sprayer",
        name: "Swarm Sprayer",
        flavor: "Sprints flank-to-flank dumping SMG magazines before anyone turns.",
        specialShift: { A: 1, L: 1, C: -1, I: -1 },
        traits: ["FastShot", "Kamikaze"],
        tagSkills: ["Guns", "Sneak", "Lockpick"],
        perks: ["RunNGun", "RapidReload", "TravelLight"],
        weaponsHint: "9mm SMG, 10mm SMG, .45 auto SMG",
      },
      {
        id: "flash_burner",
        name: "Flash Burner",
        flavor: "Hyper-aggressive firestarter turning tight lanes into chain reactions.",
        specialShift: { I: 2, P: 1, S: -1, L: -2 },
        traits: ["BuiltToDestroy", "FastShot"],
        tagSkills: ["EnergyWeapons", "Explosives", "Science"],
        perks: ["Pyromaniac", "Meltdown", "SetLasersForFunPerk"],
        weaponsHint: "incinerator, laser RCW, flamer, plasma pistol",
      },
      {
        id: "knife_dart",
        name: "Knife Dart",
        flavor: "Blindingly fast blade fighter who darts through crossfire.",
        specialShift: { S: 2, E: 1, P: -1, I: -2 },
        traits: ["Kamikaze", "SmallFrame"],
        tagSkills: ["MeleeWeapons", "Unarmed", "Survival"],
        perks: ["Slayer", "TravelLight", "Finesse"],
        weaponsHint: "combat knife, ripper, mantis gauntlet",
      },
    ],
  },
  nightstalker: {
    sign: "nightstalker",
    baseSpecial: { S: 5, P: 7, E: 5, C: 4, I: 6, A: 7, L: 6 },
    aspects: [
      {
        id: "ridge_spotter",
        name: "Ridge Spotter",
        flavor: "Reads every sightline in the dark and drops targets from the high edge.",
        specialShift: { P: 2, L: 1, S: -2, C: -1 },
        traits: ["TriggerDiscipline", "FourEyes"],
        tagSkills: ["Guns", "Sneak", "Survival"],
        perks: ["Sniper", "SilentRunning", "NightPerson"],
        weaponsHint: "hunting rifle, sniper rifle, varmint rifle",
      },
      {
        id: "pack_flanker",
        name: "Pack Flanker",
        flavor: "Slips behind cover lines with suppressed sidearms and a trench knife.",
        specialShift: { A: 2, E: 1, P: -1, I: -2 },
        traits: ["SmallFrame"],
        tagSkills: ["Guns", "MeleeWeapons", "Sneak"],
        perks: ["TheProfessional", "Ninja", "LightStep"],
        weaponsHint: "silenced .22, 10mm pistol, combat knife",
      },
      {
        id: "ghost_wire",
        name: "Ghost Wire",
        flavor: "Tech-savvy night operative cutting locks, turrets, and shields alike.",
        specialShift: { I: 2, P: 1, S: -1, E: -2 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["EnergyWeapons", "Science", "Lockpick"],
        perks: ["BetterCriticals", "VigilantRecycler", "SilentRunning"],
        weaponsHint: "gauss rifle, laser pistol, pulse gun",
      },
    ],
  },
  gecko: {
    sign: "gecko",
    baseSpecial: { S: 4, P: 6, E: 5, C: 5, I: 6, A: 7, L: 7 },
    aspects: [
      {
        id: "tunnel_rat",
        name: "Tunnel Rat",
        flavor: "Hugs low walls, darts between wrecks, and refuses to be an easy target.",
        specialShift: { A: 2, P: 1, S: -1, C: -2 },
        traits: ["SmallFrame"],
        tagSkills: ["Guns", "Sneak", "Lockpick"],
        perks: ["QuickDraw", "TravelLight", "LightStep"],
        weaponsHint: "service rifle, 9mm pistol, caravan shotgun",
      },
      {
        id: "scrap_tinker",
        name: "Scrap Tinker",
        flavor: "Nervous mechanic who keeps scavenged rifles and plasma cells humming.",
        specialShift: { I: 2, P: 1, A: -1, L: -2 },
        traits: ["GoodNatured", "BuiltToDestroy"],
        tagSkills: ["EnergyWeapons", "Repair", "Science"],
        perks: ["JuryRigging", "VigilantRecycler", "PackRat"],
        weaponsHint: "recharger rifle, laser pistol, plasma pistol",
      },
      {
        id: "lucky_runner",
        name: "Lucky Runner",
        flavor: "Panics on contact, sprays wildly, and somehow clips every vital spot.",
        specialShift: { L: 2, C: 1, E: -1, I: -2 },
        traits: ["FastShot", "WildWasteland"],
        tagSkills: ["Guns", "Barter", "Survival"],
        perks: ["Finesse", "RunNGun", "MissFortunePerk"],
        weaponsHint: "10mm SMG, sawed-off shotgun, cowboy repeater",
      },
    ],
  },
  brahmin: {
    sign: "brahmin",
    baseSpecial: { S: 7, P: 5, E: 7, C: 6, I: 5, A: 4, L: 6 },
    aspects: [
      {
        id: "caravan_guard",
        name: "Caravan Guard",
        flavor: "Hauls the heavy rifle and extra ammo without dropping pace.",
        specialShift: { S: 1, E: 1, I: -1, L: -1 },
        traits: ["GoodNatured"],
        tagSkills: ["Guns", "Repair", "Barter"],
        perks: ["StrongBack", "Toughness", "WeaponHandling"],
        weaponsHint: "light machine gun, caravan shotgun, service rifle",
      },
      {
        id: "trail_sawbones",
        name: "Trail Sawbones",
        flavor: "Keeps the whole crew fed, patched, and standing through long fights.",
        specialShift: { I: 2, C: 1, S: -2, A: -1 },
        traits: ["GoodNatured"],
        tagSkills: ["Medicine", "Survival", "Guns"],
        perks: ["FastMetabolism", "LeadBelly", "LivingAnatomy"],
        weaponsHint: "cowboy repeater, single shotgun, 9mm pistol",
      },
      {
        id: "pack_quartermaster",
        name: "Pack Quartermaster",
        flavor: "Carries grenades, spare parts, and keeps everyone's gear firing.",
        specialShift: { S: 1, I: 1, C: 1, A: -1, L: -2 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Explosives", "Repair", "Barter"],
        perks: ["PackRat", "LongHaul", "JuryRigging"],
        weaponsHint: "grenade rifle, frag grenades, lever-action shotgun",
      },
    ],
  },
  coyote: {
    sign: "coyote",
    baseSpecial: { S: 5, P: 6, E: 5, C: 6, I: 5, A: 6, L: 7 },
    aspects: [
      {
        id: "dust_gunslinger",
        name: "Dust Gunslinger",
        flavor: "Fast-talking lever-action and revolver showoff.",
        specialShift: { A: 2, L: 1, E: -1, I: -2 },
        traits: ["FastShot"],
        tagSkills: ["Guns", "Speech", "Barter"],
        perks: ["Cowboy", "Gunslinger", "QuickDraw"],
        weaponsHint: "service rifle, .357 magnum, cowboy repeater",
      },
      {
        id: "alley_hustler",
        name: "Alley Hustler",
        flavor: "Freeside smooth-talker who fights dirty when the bluff runs out.",
        specialShift: { C: 2, I: 1, S: -2, E: -1 },
        traits: ["WildWasteland", "SmallFrame"],
        tagSkills: ["Guns", "Lockpick", "Speech"],
        perks: ["TheProfessional", "Finesse", "MysteriousStranger"],
        weaponsHint: "10mm pistol, .45 auto pistol, switchblade",
      },
      {
        id: "junkyard_bomber",
        name: "Junkyard Bomber",
        flavor: "Cackles while lobbing dynamite and tin-can grenades over car wrecks.",
        specialShift: { S: 1, P: 1, E: 1, C: -2, L: -1 },
        traits: ["LooseCannon"],
        tagSkills: ["Explosives", "Repair", "Survival"],
        perks: ["HeaveHo", "DemolitionExpert", "SplashDamage"],
        weaponsHint: "dynamite, tin grenade, 25mm grenade APW",
      },
    ],
  },
  yao_guai: {
    sign: "yao_guai",
    baseSpecial: { S: 8, P: 5, E: 8, C: 3, I: 4, A: 5, L: 7 },
    aspects: [
      {
        id: "iron_maul",
        name: "Iron Maul",
        flavor: "Soaks gunfire in silence, then caves in anyone who lets them close.",
        specialShift: { S: 1, E: 1, P: -1, I: -1 },
        traits: ["HeavyHanded"],
        tagSkills: ["MeleeWeapons", "Unarmed", "Survival"],
        perks: ["UnstoppableForce", "SuperSlam", "Stonewall"],
        weaponsHint: "sledgehammer, chainsaw, ballistic fist",
      },
      {
        id: "mountain_hunter",
        name: "Mountain Hunter",
        flavor: "Heavy-caliber woodsman who drops big game with slow, punishing shots.",
        specialShift: { P: 2, A: 1, S: -2, L: -1 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Guns", "Survival", "Repair"],
        perks: ["Hunter", "WeaponHandling", "Commando"],
        weaponsHint: "brush gun, hunting rifle, hunting shotgun",
      },
      {
        id: "cornered_fury",
        name: "Cornered Fury",
        flavor: "Quiet bruiser who gets exponentially deadlier the moment they bleed.",
        specialShift: { E: 1, I: 2, C: -1, A: -1, L: -1 },
        traits: ["BuiltToDestroy"],
        tagSkills: ["EnergyWeapons", "Guns", "Medicine"],
        perks: ["NerdRage", "Toughness", "BloodyMess"],
        weaponsHint: "plasma caster, gatling laser, assault carbine",
      },
    ],
  },
  mantis: {
    sign: "mantis",
    baseSpecial: { S: 4, P: 7, E: 5, C: 3, I: 8, A: 7, L: 6 },
    aspects: [
      {
        id: "surgical_optic",
        name: "Surgical Optic",
        flavor: "Treats combat as geometry; picks apart weak points with cold beams.",
        specialShift: { P: 2, I: 1, S: -1, E: -1, C: -1 },
        traits: ["TriggerDiscipline", "FourEyes"],
        tagSkills: ["EnergyWeapons", "Science", "Medicine"],
        perks: ["LaserCommander", "LivingAnatomy", "ConcentratedFire"],
        weaponsHint: "laser rifle, AER14 prototype, gauss rifle",
      },
      {
        id: "scalpel_blade",
        name: "Scalpel Blade",
        flavor: "Clinical close-quarters assassin who knows exactly where arteries sit.",
        specialShift: { A: 2, L: 1, E: -1, I: -2 },
        traits: ["BuiltToDestroy", "SmallFrame"],
        tagSkills: ["MeleeWeapons", "Sneak", "Medicine"],
        perks: ["Ninja", "Finesse", "BetterCriticals"],
        weaponsHint: "chance's knife, katana, shishkebab",
      },
      {
        id: "ballistics_clerk",
        name: "Ballistics Clerk",
        flavor: "Counts every round, measures windage, and files corpses like paperwork.",
        specialShift: { P: 1, I: 1, L: 1, S: -1, C: -1, A: -1 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Guns", "Repair", "Science"],
        perks: ["CenterOfMass", "HandLoader", "MathWrath"],
        weaponsHint: "marksman carbine, that gun, sniper rifle",
      },
    ],
  },
  bloatfly: {
    sign: "bloatfly",
    baseSpecial: { S: 4, P: 6, E: 4, C: 7, I: 5, A: 7, L: 7 },
    aspects: [
      {
        id: "loudmouth_gunner",
        name: "Loudmouth Gunner",
        flavor: "Never stops trash-talking while peppering the skyline with wild bursts.",
        specialShift: { A: 1, L: 1, E: -1, I: -1 },
        traits: ["FastShot", "Kamikaze"],
        tagSkills: ["Guns", "Speech", "Barter"],
        perks: ["SprayAndPray", "RunNGun", "QuickDraw"],
        weaponsHint: "10mm SMG, assault carbine, 9mm SMG",
      },
      {
        id: "firecracker_pest",
        name: "Firecracker Pest",
        flavor: "Tosses loud noise-makers from the back row and sprints the second anyone looks.",
        specialShift: { P: 1, C: 1, S: -1, E: -1 },
        traits: ["LooseCannon", "WildWasteland"],
        tagSkills: ["Explosives", "Speech", "Sneak"],
        perks: ["HeaveHo", "SplashDamage", "TravelLight"],
        weaponsHint: "dynamite, plasma grenade, grenade pistol",
      },
      {
        id: "glitter_zapper",
        name: "Glitter Zapper",
        flavor: "Flashy energy-weapon showboat who loves bright beams and loud brags.",
        specialShift: { I: 2, C: 1, S: -1, E: -1, A: -1 },
        traits: ["BuiltToDestroy", "FastShot"],
        tagSkills: ["EnergyWeapons", "Science", "Speech"],
        perks: ["SetLasersForFunPerk", "PlasmaSpaz", "Finesse"],
        weaponsHint: "laser RCW, plasma pistol, plasma defender",
      },
    ],
  },
  lakelurk: {
    sign: "lakelurk",
    baseSpecial: { S: 5, P: 7, E: 6, C: 5, I: 6, A: 5, L: 6 },
    aspects: [
      {
        id: "static_prophet",
        name: "Static Prophet",
        flavor: "Listens for the Atom's hum and wields glowing plasma like a rite.",
        specialShift: { P: 1, I: 2, S: -2, A: -1 },
        traits: ["WildWasteland", "TriggerDiscipline"],
        tagSkills: ["EnergyWeapons", "Science", "Survival"],
        perks: ["RadChild", "Meltdown", "VigilantRecycler"],
        weaponsHint: "plasma rifle, recharger pistol, Q-35 matter modulator",
      },
      {
        id: "river_warden",
        name: "River Warden",
        flavor: "Patient turf-guard who waits in the reeds and never wastes a shell.",
        specialShift: { S: 1, E: 2, C: -1, I: -1, L: -1 },
        traits: ["TriggerDiscipline"],
        tagSkills: ["Guns", "Survival", "Medicine"],
        perks: ["Toughness", "LeadBelly", "RadResistance"],
        weaponsHint: "service rifle, hunting shotgun, trail carbine",
      },
      {
        id: "mire_stalker",
        name: "Mire Stalker",
        flavor: "Quiet ambusher who strikes from stillness and disappears back into shadow.",
        specialShift: { P: 1, A: 2, S: -1, C: -2 },
        traits: ["FourEyes", "SmallFrame"],
        tagSkills: ["Unarmed", "Sneak", "Survival"],
        perks: ["SilentRunning", "PiercingStrike", "NightPerson"],
        weaponsHint: "power fist, mantis gauntlet, love and hate",
      },
    ],
  },
};

export interface CharacterBuild {
  sign: SignId;
  aspectId: string;
  aspectName: string;
  flavor: string;
  level: number;
  /** Canonical 40-point SPECIAL (before trait bonuses like SmallFrame +1 AGI). */
  baseSpecial: SpecialBlock;
  /** Effective SPECIAL after Trait modifiers (clamped 1..10). */
  special: SpecialBlock;
  /** 1-2 FalloutNV.esm Trait EditorIDs. */
  traits: string[];
  /** 3 Tag Skills. */
  tagSkills: [SkillId, SkillId, SkillId];
  /** Full 13-skill sheet computed via the real Fallout: New Vegas formula + level progression. */
  skills: Record<SkillId, number>;
  /** 2-3 FalloutNV.esm Perk EditorIDs unlocked at this level. */
  perks: string[];
  weaponsHint: string;
}

/** Deterministic PRNG (Mulberry32 seeded by FNV-1a) for organic, reproducible builds. */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function makeRng(seed: string): () => number {
  let a = hash32(seed) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** List all 36 Sign × Aspect packages (or filter to one sign). */
export function listBuildPackages(signId?: string | null): { sign: SignId; baseSpecial: SpecialBlock; aspects: AspectPackage[] }[] {
  if (signId) {
    const s = getSign(signId);
    if (!s) return [];
    const cat = SIGN_BUILDS[s.id];
    return [{ sign: s.id, baseSpecial: { ...cat.baseSpecial }, aspects: [...cat.aspects] }];
  }
  return (Object.keys(SIGN_BUILDS) as SignId[]).map((id) => ({
    sign: id,
    baseSpecial: { ...SIGN_BUILDS[id].baseSpecial },
    aspects: [...SIGN_BUILDS[id].aspects],
  }));
}

export function findAspect(sign: SignId, aspectId?: string | null): AspectPackage | null {
  if (!aspectId) return null;
  const norm = aspectId.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return SIGN_BUILDS[sign].aspects.find((a) => a.id === norm || a.name.toLowerCase() === aspectId.trim().toLowerCase()) ?? null;
}

/** Roll a complete, non-cookie-cutter Fallout: New Vegas character sheet for a Wasteland Sign.
 *  - Deterministic for a given `seed` (`charId`).
 *  - Base SPECIAL strictly sums to 40 (each stat 2..9 before traits).
 *  - Adds subtle zero-sum organic jitter (±1 swaps) so two characters of the same Sign + Aspect stay distinct.
 *  - Computes all 13 FNV skills using the real FNV formula + level growth (2 perks at lvl 1–4, 3 perks at lvl 5+). */
export function rollBuild(
  signOrNull: string | null | undefined,
  seed: string,
  opts: { aspect?: string | null; level?: number; jitter?: boolean } = {},
): CharacterBuild {
  const signObj = getSign(signOrNull) ?? signFor(seed);
  const cat = SIGN_BUILDS[signObj.id];
  const rng = makeRng(`${seed}:${signObj.id}`);
  const level = Math.max(1, Math.min(20, Math.round(opts.level ?? 4)));

  const aspect = findAspect(signObj.id, opts.aspect) ?? cat.aspects[Math.floor(rng() * cat.aspects.length)]!;

  // 1. Start from sign baseSpecial + aspect shift (normalize strictly to 40, clamped 2..9)
  const base: SpecialBlock = { ...cat.baseSpecial };
  for (const k of SPECIAL_KEYS) {
    base[k] = Math.max(2, Math.min(9, base[k] + (aspect.specialShift[k] ?? 0)));
  }

  // 2. Apply 2 deterministic zero-sum ±1 organic swaps so no two characters are exact stat clones
  if (opts.jitter !== false) {
    for (let i = 0; i < 2; i++) {
      const up = SPECIAL_KEYS[Math.floor(rng() * SPECIAL_KEYS.length)]!;
      const dn = SPECIAL_KEYS[Math.floor(rng() * SPECIAL_KEYS.length)]!;
      if (up !== dn && base[up] < 9 && base[dn] > 2) {
        base[up]++;
        base[dn]--;
      }
    }
  }

  // Re-normalize to exact 40-point canonical budget in case clamping shifted sum
  let sum = SPECIAL_KEYS.reduce((acc, k) => acc + base[k], 0);
  while (sum < 40) {
    const k = SPECIAL_KEYS.find((x) => base[x] < 9)!;
    base[k]++;
    sum++;
  }
  while (sum > 40) {
    const k = SPECIAL_KEYS.find((x) => base[x] > 2)!;
    base[k]--;
    sum--;
  }

  // 3. Apply real FNV Trait SPECIAL modifiers (clamped 1..10)
  const special: SpecialBlock = { ...base };
  for (const tId of aspect.traits) {
    const t = FNV_TRAITS[tId];
    if (!t?.specialMod) continue;
    for (const k of SPECIAL_KEYS) {
      if (t.specialMod[k]) special[k] = Math.max(1, Math.min(10, special[k] + t.specialMod[k]!));
    }
  }

  // 4. Compute canonical FNV starting skills: 2 + 2*stat + ceil(L/2) + (tagged ? 15 : 0) + traitMod
  const skills = {} as Record<SkillId, number>;
  const luckBonus = Math.ceil(special.L / 2);
  const tagSet = new Set<SkillId>(aspect.tagSkills);
  // Real FNV skill points per level past 1 = 10 + floor(INT / 2); distribute 70% into tag skills, 30% into 2 support skills.
  const ptsPerLevel = 10 + Math.floor(special.I / 2);
  const totalLevelPts = Math.max(0, level - 1) * ptsPerLevel;
  const perTagBonus = Math.floor((totalLevelPts * 0.72) / 3);
  const spillBonus = Math.floor((totalLevelPts * 0.28) / 2);
  const nonTagged = SKILL_IDS.filter((s) => !tagSet.has(s));
  const secondaryA = nonTagged[Math.floor(rng() * nonTagged.length)]!;
  const secondaryB = nonTagged[(nonTagged.indexOf(secondaryA) + 3) % nonTagged.length]!;

  for (const sk of SKILL_IDS) {
    const statVal = special[SKILL_STAT[sk]];
    let v = 2 + 2 * statVal + luckBonus + (tagSet.has(sk) ? 15 : 0);
    for (const tId of aspect.traits) {
      const m = FNV_TRAITS[tId]?.skillMod?.[sk];
      if (m) v += m;
    }
    if (tagSet.has(sk)) v += perTagBonus;
    else if (sk === secondaryA || sk === secondaryB) v += spillBonus;
    skills[sk] = Math.max(5, Math.min(100, Math.round(v)));
  }

  // 5. Select perks by level (2 perks at lvl 1..4, all 3 perks at lvl 5+)
  const perks = level >= 5 ? [...aspect.perks] : aspect.perks.slice(0, 2);

  return {
    sign: signObj.id,
    aspectId: aspect.id,
    aspectName: aspect.name,
    flavor: aspect.flavor,
    level,
    baseSpecial: base,
    special,
    traits: [...aspect.traits],
    tagSkills: [...aspect.tagSkills] as [SkillId, SkillId, SkillId],
    skills,
    perks,
    weaponsHint: aspect.weaponsHint,
  };
}

/** Compact plain-text summary for `mind.ts` packets (in-world flavor, no raw stat dumps). */
export function buildPersonaLine(b: CharacterBuild): string {
  const traitNames = b.traits.map((id) => FNV_TRAITS[id]?.name ?? id).join(", ");
  const perkNames = b.perks.map((id) => FNV_PERKS[id]?.name ?? id).join(", ");
  const tagNames = b.tagSkills.map((s) => s.replace(/([a-z])([A-Z])/g, "$1 $2")).join(", ");
  return `Calling: ${b.aspectName} (${b.flavor}) | Trained in ${tagNames} | Traits: ${traitNames} | Perks: ${perkNames}`;
}

/** Readable full character sheet for MCP inspection (`npc_character`). */
export function formatBuildSheet(b: CharacterBuild): string {
  const sp = SPECIAL_KEYS.map((k) => `${k}:${b.special[k]}`).join(" ");
  const traits = b.traits.map((id) => {
    const t = FNV_TRAITS[id];
    return t ? `${t.name} (${t.effect})` : id;
  }).join("; ");
  const perks = b.perks.map((id) => {
    const p = FNV_PERKS[id];
    return p ? `${p.name} (${p.effect})` : id;
  }).join("; ");
  const tags = b.tagSkills.map((s) => `${s} ${b.skills[s]}`).join(", ");
  return [
    `Build: ${b.aspectName} [sign=${b.sign}, aspect=${b.aspectId}, lvl ${b.level}] — ${b.flavor}`,
    `  SPECIAL (${SPECIAL_KEYS.reduce((a, k) => a + b.baseSpecial[k], 0)}pt base): ${sp}`,
    `  Tag Skills: ${tags}`,
    `  Traits: ${traits}`,
    `  Perks: ${perks}`,
    `  Favored gear: ${b.weaponsHint}`,
  ].join("\n");
}
