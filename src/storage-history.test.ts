/**
 * L'historique ne se perd pas : ni quand un match enregistré ne passe plus le
 * schéma, ni au-delà des 200 matchs de la copie locale.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdb } from '@mister-guiiug/dev-pwa-config/idb';
import type { SavedMatch } from './schemas';

const LOCAL = 'mb_match_history';

const match = (id: string): SavedMatch => ({
  id,
  completedAt: 1_717_000_000_000,
  config: {
    type: 'singles',
    sets: 2,
    points: 21,
    cap: 30,
    sideChange: 'each-set',
    team1: { primary: 'Alice', primaryId: 'p-a' },
    team2: { primary: 'Bob', primaryId: 'p-b' },
  },
  setScores: [
    { team1: 21, team2: 15 },
    { team1: 21, team2: 18 },
  ],
  finalSetWins: { team1: 2, team2: 0 },
  winner: 'team1',
});
/** Un match que le schéma refuse, avec un champ d'une version future. */
const unreadable = { ...match('futur'), winner: 'nul', arbitre: 'Chloé' };

const idb = createIdb('miss-badminton');
const ids = (items: unknown) => (items as { id: string }[]).map(m => m.id);
const stored = () => idb.get('history');
const local = () => JSON.parse(localStorage.getItem(LOCAL) ?? '[]') as unknown;

/** Pose un état, puis charge le module comme au démarrage de l'application. */
async function start(inIdb: unknown, inLocal: unknown = inIdb) {
  localStorage.setItem('mb_data_version', '2');
  localStorage.setItem('mb_players_version', '1');
  localStorage.setItem(
    'mb_players',
    JSON.stringify([
      { id: 'p-a', name: 'Alice', createdAt: 1 },
      { id: 'p-b', name: 'Bob', createdAt: 2 },
    ])
  );
  if (inLocal !== undefined) {
    localStorage.setItem(
      LOCAL,
      typeof inLocal === 'string' ? inLocal : JSON.stringify(inLocal)
    );
  }
  if (inIdb !== undefined) await idb.set('history', inIdb);
  vi.resetModules();
  return (await import('./storage')).storage;
}

beforeEach(async () => {
  localStorage.clear();
  await idb.clear();
});

describe('un match illisible dans l’historique', () => {
  const seed = [match('m1'), unreadable, match('m2')];

  it('n’empêche pas de lire les autres', async () => {
    const storage = await start(seed);
    expect(ids(storage.loadHistory())).toEqual(['m1', 'm2']);
    expect(ids(await storage.loadHistoryAsync())).toEqual(['m1', 'm2']);
    expect(await stored()).toEqual(seed);
  });

  it('survit, avec les autres, à l’enregistrement d’un nouveau match', async () => {
    const storage = await start(seed);
    storage.saveMatchToHistory(match('m3'));
    await vi.waitFor(async () =>
      expect(await stored()).toEqual([match('m3'), ...seed])
    );
    expect(local()).toEqual([match('m3'), ...seed]);
  });

  it('survit à la suppression d’un autre, à un renommage et à une correction', async () => {
    const storage = await start(seed);
    storage.removeMatchFromHistory('m2');
    expect(storage.renamePlayer('p-a', 'Alicia')).toBe('ok');
    storage.updateMatchInHistory({ ...match('m1'), winner: 'team2' });
    await vi.waitFor(async () =>
      expect(await stored()).toEqual([
        { ...match('m1'), winner: 'team2' },
        unreadable,
      ])
    );
    expect(local()).toEqual(await stored());
  });

  it('survit à un import, sauf si le fichier apporte ce même match', async () => {
    const storage = await start(seed);
    storage.replaceHistory([match('importé')]);
    await vi.waitFor(async () =>
      expect(await stored()).toEqual([match('importé'), unreadable])
    );
    storage.replaceHistory([match('futur')]);
    await vi.waitFor(async () =>
      expect(await stored()).toEqual([match('futur')])
    );
  });

  it('part avec le reste quand on efface tout', async () => {
    const storage = await start(seed);
    storage.clearHistory();
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
    expect(localStorage.getItem(LOCAL)).toBeNull();
  });
});

describe('un historique entièrement illisible', () => {
  it('n’est pas remplacé par la copie locale au démarrage', async () => {
    const storage = await start([unreadable], [match('m1')]);
    expect(ids(await storage.loadHistoryAsync())).toEqual(['m1']);
    expect(await stored()).toEqual([match('m1'), unreadable]);
  });

  it('est mis de côté s’il n’est pas une liste', async () => {
    const storage = await start({ abîmé: true }, '{coupé');
    storage.saveMatchToHistory(match('m1'));
    await vi.waitFor(async () => expect(await stored()).toEqual([match('m1')]));
    expect(await idb.get('history_invalid')).toEqual({ abîmé: true });
    const aside = Object.keys(localStorage).filter(k =>
      k.startsWith(`${LOCAL}_invalid_`)
    );
    expect(aside.map(k => localStorage.getItem(k))).toEqual(['{coupé']);
  });
});

describe('l’historique complet', () => {
  const many = Array.from({ length: 250 }, (_, i) => match(`m${i}`));

  it('garde ses 250 matchs quand on finit une partie puis corrige un score', async () => {
    await start(many, many.slice(0, 200));
    const { useMatchStore } = await import('./store/useMatchStore');
    await vi.waitFor(() =>
      expect(useMatchStore.getState().matchHistory).toHaveLength(250)
    );
    useMatchStore.getState().saveToHistory(match('neuf'));
    useMatchStore.getState().editHistorySetScore('neuf', 0, 21, 3);
    await vi.waitFor(async () => {
      const items = (await stored()) as SavedMatch[];
      expect(items[0]?.setScores[0]).toEqual({ team1: 21, team2: 3 });
      expect(items).toHaveLength(251);
    });
    expect(useMatchStore.getState().matchHistory).toHaveLength(251);
  });

  it('repart de la copie locale si IndexedDB est encore vide', async () => {
    const storage = await start(undefined, [match('m1')]);
    storage.saveMatchToHistory(match('m2'));
    await vi.waitFor(async () =>
      expect(ids(await stored())).toEqual(['m2', 'm1'])
    );
  });

  it('garde deux matchs enregistrés coup sur coup', async () => {
    const storage = await start([match('m1')]);
    storage.saveMatchToHistory(match('m2'));
    storage.saveMatchToHistory(match('m3'));
    await vi.waitFor(async () =>
      expect(ids(await stored())).toEqual(['m3', 'm2', 'm1'])
    );
  });

  it('n’écrit rien quand la lecture échoue sur une clé présente', async () => {
    const storage = await start([match('m1')]);
    const get = vi
      .spyOn(IDBObjectStore.prototype, 'get')
      .mockImplementation(() => {
        throw new Error('lecture refusée');
      });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    storage.saveMatchToHistory(match('m2'));
    await storage.loadHistoryAsync();
    expect(put).not.toHaveBeenCalled();
    get.mockRestore();
    put.mockRestore();
    expect(ids(await stored())).toEqual(['m1']);
  });
});
