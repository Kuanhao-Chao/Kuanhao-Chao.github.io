/** The colors of Proofreader Classic's pixel art. */
import { isDarkTheme } from '../lib/theme';

interface Palette {
  bg: string;
  floor: string;
  wall: string;
  shade: string;
  ink: string;
  muted: string;
  accent: string;
  light: string;
  danger: string;
  gold: string;
  bases: string[];
}
export function pixelPalette(skin = 0): Palette {
  const accents = ['#63d5ad', '#73c9f0', '#efc36d', '#c4a2f0'];
  const dark = isDarkTheme();
  return dark
    ? {
        bg: '#101b26',
        floor: '#1d2c37',
        wall: '#385768',
        shade: '#243d4c',
        ink: '#ecf4e7',
        muted: '#a6c0c7',
        accent: accents[Math.floor(skin)] ?? accents[0],
        light: '#d8f3e4',
        danger: '#fa9b87',
        gold: '#efc36d',
        bases: ['#72d6ad', '#89c7f0', '#efc36d', '#c4a2f0'],
      }
    : {
        bg: '#edf1e6',
        floor: '#d6e1d6',
        wall: '#7e9f9b',
        shade: '#5d807f',
        ink: '#17383e',
        muted: '#446366',
        accent: ['#236e59', '#215d89', '#7a541a', '#69478c'][Math.floor(skin)] ?? '#236e59',
        light: '#f8f9e9',
        danger: '#a74336',
        gold: '#9c681d',
        bases: ['#6fcca0', '#82b6df', '#e5bc68', '#bb98d9'],
      };
}
