import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PUZZLES } from '../lib/bayRoute';
import { sideProjects } from './cv';

describe('side-project catalog', () => {
  it('is where the All games link on every game page goes', () => {
    const layout = readFileSync('src/layouts/GameLayout.astro', 'utf8');
    const [, page, place] = layout.match(/class="game-head-more" href="\/([a-z-]+)\/(?:#([a-z-]+))?"/)!;
    const listing = readFileSync(`src/pages/${page}.astro`, 'utf8');
    expect(place).toBeTruthy();
    const section = listing.slice(listing.indexOf(`id="${place}"`));
    expect(listing).toContain(`id="${place}"`);
    expect(section).toContain('sideProjects.map');
  });
  it('keeps the requested featured sequence and moves the four lower-priority games to the end', () => {
    expect(sideProjects.map((game) => game.name)).toEqual([
      'Biobaby',
      'Tank Fire',
      'Genome Jumper',
      '100-Floor Descent',
      'Little Light Below',
      'Flappy Penguin',
      'Proofreader',
      'Proofreader Classic',
      'Dino Run',
      'Snake',
      'Tetris',
      'Chinese Chess',
      '2048',
      'Minesweeper',
      'CRISPR Commander',
      'Phage Defense',
      'Jetpack Joyride',
      'BayRoute',
    ]);
    expect(new Set(sideProjects.map((game) => game.name)).size).toBe(18);
  });
  it('preserves every game destination independently of its listing position', () => {
    expect(Object.fromEntries(sideProjects.map((game) => [game.name, game.url]))).toEqual({
      Biobaby: 'https://storage.googleapis.com/storage.khchao.com/biobaby/index.html',
      'Tank Fire': 'https://storage.googleapis.com/storage.khchao.com/tanks_fire/index.html',
      'Flappy Penguin':
        'https://storage.googleapis.com/storage.khchao.com/flappy_penguin/index.html',
      'CRISPR Commander': '/games/crispr-commander/',
      'Phage Defense': '/games/phage-defense/',
      'Genome Jumper': '/games/genome-jumper/',
      Proofreader: '/games/proofreader/',
      'Proofreader Classic': '/games/proofreader-classic/',
      'Dino Run': '/games/dino-run/',
      Snake: '/games/snake/',
      Tetris: '/games/tetris/',
      'Jetpack Joyride': '/games/jetpack-joyride/',
      'Chinese Chess': '/games/chinese-chess/',
      BayRoute: '/games/bay-route/',
      '2048': '/games/2048/',
      Minesweeper: '/games/minesweeper/',
      '100-Floor Descent': '/games/100-floor-descent/',
      'Little Light Below': '/games/little-light-below/',
    });
    expect(new Set(sideProjects.map((game) => game.url)).size).toBe(18);
    for (const project of sideProjects) expect(project.detail.length).toBeGreaterThan(50);
  });
  it('presents BayRoute as maps to solve, not as a navigation service', () => {
    const detail = sideProjects.find((game) => game.name === 'BayRoute')?.detail;
    expect(PUZZLES).toHaveLength(12);
    expect(detail).toContain('Twelve small road maps');
    expect(detail).toContain('a selection of real roads');
    expect(detail).not.toMatch(/directions|navigat|teaching lab/i);
  });
});
