/*
 * What the passive and active effects of the items do, for the ones that matter when choosing by the game
 * (D-145). Data Dragon only gives them as text, without figures for many, so they are written by hand and 🧪.
 * The stats (armor, penetration, tenacity…) are not here: those are read from Data Dragon every patch.
 */
import type { ItemId } from './types';

export interface ItemEffect {
  /** 0 to 1: how much it saves its owner from being killed in an instant. */
  survive?: number;
  /** The same, only against magic damage. */
  surviveMagic?: number;
  /** 0 to 1: how much it takes away crowd control, besides the tenacity in its stats. */
  cleanse?: number;
  /** The part of the damage of basic attacks, and of critical strikes, that it takes away. */
  lessAttacks?: number;
  lessCrits?: number;
  /** The part of the targets' armor or magic resist it removes, besides the penetration in its stats. */
  shredArmor?: number;
  shredMagicResist?: number;
  /** The damage it adds that grows with the target's health, as a part of all my damage. */
  healthDamage?: number;
  /** 0 to 1: how much it cuts shields. */
  cutsShields?: number;
  /** 0 to 1: how much it gives an ally who attacks, one who deals magic damage, or one they jump on. */
  boostsAttacks?: number;
  boostsMagic?: number;
  protects?: number;
  /** 0 to 1: how much it does for the whole team against damage that comes at once. */
  shieldsTeam?: number;
}

export const ITEM_EFFECTS: Readonly<Record<ItemId, ItemEffect>> = {
  2504: { surviveMagic: 0.6 }, // Kaenic Rookern
  2524: { boostsAttacks: 0.6 }, // Bandlepipes
  2525: { survive: 0.6, cleanse: 0.2 }, // Protoplasm Harness
  3026: { survive: 1 }, // Guardian Angel
  3036: { healthDamage: 0.07 }, // Lord Dominik's Regards
  3047: { lessAttacks: 0.1 }, // Plated Steelcaps
  3053: { survive: 0.7 }, // Sterak's Gage
  3071: { shredArmor: 0.24 }, // Black Cleaver
  3075: { lessAttacks: 0.05 }, // Thornmail
  3102: { surviveMagic: 0.6, cleanse: 0.35 }, // Banshee's Veil
  3107: { protects: 0.3 }, // Redemption
  3109: { protects: 1 }, // Knight's Vow
  3110: { lessAttacks: 0.2 }, // Frozen Heart
  3128: { healthDamage: 0.08 }, // Deathfire Grasp
  3139: { cleanse: 1 }, // Mercurial Scimitar
  3143: { lessCrits: 0.3 }, // Randuin's Omen
  3153: { healthDamage: 0.14 }, // Blade of The Ruined King
  3156: { surviveMagic: 0.7 }, // Maw of Malmortius
  3157: { survive: 1 }, // Zhonya's Hourglass
  3174: { lessAttacks: 0.1 }, // Armored Advance
  3190: { shieldsTeam: 0.9, protects: 0.4 }, // Locket of the Iron Solari
  3222: { cleanse: 0.9, protects: 0.3 }, // Mikael's Blessing
  3302: { shredArmor: 0.15, shredMagicResist: 0.15 }, // Terminus
  3504: { boostsAttacks: 1 }, // Ardent Censer
  3814: { survive: 0.3, surviveMagic: 0.3, cleanse: 0.35 }, // Edge of Night
  4010: { shredMagicResist: 0.24 }, // Bloodletter's Curse
  4011: { boostsAttacks: 0.6 }, // Sword of Blossoming Dawn
  4012: { cleanse: 0.6, protects: 0.4 }, // Sin Eater
  4015: { healthDamage: 0.07 }, // Perplexity
  4016: { boostsMagic: 0.6 }, // Wordless Promise
  4017: { healthDamage: 0.06 }, // Hellfire Hatchet
  6333: { survive: 0.5 }, // Death's Dance
  6616: { boostsMagic: 1 }, // Staff of Flowing Water
  6653: { healthDamage: 0.12 }, // Liandry's Torment
  6673: { survive: 0.7 }, // Immortal Shieldbow
  6692: { survive: 0.3 }, // Eclipse
  6695: { cutsShields: 1 }, // Serpent's Fang
  8010: { shredMagicResist: 0.24 }, // Bloodletter's Curse
  8020: { boostsMagic: 0.5 }, // Abyssal Mask
};
/** Every completed or component item that applies Grievous Wounds. */
export const HAS_WOUNDS: readonly ItemId[] = [3033, 3075, 3076, 3123, 3165, 3916, 6609];

export const effectOf = (id: ItemId): ItemEffect => ITEM_EFFECTS[id] ?? {};
