/**
 * L'historique persisté, lu match par match.
 *
 * Le schéma portait sur le TABLEAU : un seul match refusé, et les autres
 * disparaissaient avec lui ; l'écriture suivante repartait alors d'une liste
 * vide et la posait sur l'historique entier. Ici, un match que cette version ne
 * sait pas lire reste à sa place : il ne s'affiche pas, mais aucune écriture ne
 * le retire, et une version qui le comprend le retrouvera.
 */
import { SavedMatchSchema, type SavedMatch } from './schemas';

function readMatch(item: unknown): SavedMatch | null {
  const result = SavedMatchSchema.safeParse(item);
  return result.success ? result.data : null;
}

/** L'identifiant d'un élément, même si le reste du match est illisible. */
function idOf(item: unknown): unknown {
  return typeof item === 'object' && item !== null && 'id' in item
    ? item.id
    : undefined;
}

export function readableMatches(items: readonly unknown[]): SavedMatch[] {
  return items.map(readMatch).filter(m => m !== null);
}

export function hasMatch(items: readonly unknown[], id: string): boolean {
  return items.some(item => idOf(item) === id);
}

export function withoutMatch(items: readonly unknown[], id: string): unknown[] {
  return items.filter(item => idOf(item) !== id);
}

/** Remplace les matchs lisibles de même identifiant ; le reste ne bouge pas. */
export function withUpdatedMatches(
  items: readonly unknown[],
  matches: readonly SavedMatch[]
): unknown[] {
  const byId = new Map(matches.map(m => [m.id, m]));
  return items.map(item => {
    const current = readMatch(item);
    return (current && byId.get(current.id)) ?? item;
  });
}

/** Les éléments illisibles, hors ceux qu'une liste neuve sait remplacer. */
export function unreadableItems(
  items: readonly unknown[],
  replacedBy: readonly SavedMatch[]
): unknown[] {
  return items.filter(
    item =>
      readMatch(item) === null && !replacedBy.some(m => m.id === idOf(item))
  );
}
