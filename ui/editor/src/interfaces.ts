import type { Role, Rules } from 'shogiops/types';

export interface EditorData {
  element: HTMLElement | undefined;
  baseUrl: string;
  sfen: string;
  variant: Rules;
  options: EditorOptions;
  pref: any;
  embed: boolean;
  static?: boolean;
}

export interface EditorOptions {
  orientation?: Color;
  holodori?: boolean;
  onChange?: (sfen: string, variant: VariantKey, orientation: Color) => void;
}

export interface EditorState {
  sfen: string;
  playableSfen: string | undefined;
}

export type SpecialSelected = 'pointer' | 'trash';
export function isSpecialSelected(s: string): s is SpecialSelected {
  return ['pointer', 'trash'].includes(s);
}

export type Selected = SpecialSelected | [Color, Role];
