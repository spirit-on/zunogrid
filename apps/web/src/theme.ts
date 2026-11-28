import { createTheme, type MantineColorsTuple } from '@mantine/core';

/**
 * Roxo da marca Spiriton. O shade 7 é o --color-brand do site (#5b1fa6)
 * e o 9 é o --color-brand-deep (#2f0f5c). Ver brand/README.md.
 */
const brand: MantineColorsTuple = [
  '#f3eefb',
  '#e5daf6',
  '#cab3ee',
  '#ae8ae4',
  '#9667da',
  '#8150d2',
  '#6a2bbd',
  '#5b1fa6',
  '#4a1888',
  '#2f0f5c',
];

export const theme = createTheme({
  colors: { brand },
  primaryColor: 'brand',
  primaryShade: { light: 7, dark: 6 },
  defaultRadius: 'xs',
  // IBM Plex Sans (styles/fonts.css): sóbria e corporativa; as do sistema ficam de reserva.
  fontFamily: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
  headings: { fontFamily: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif", fontWeight: '600' },
  // Mantine 7+ não põe cursor de mãozinha em botões, menus, checkboxes etc. por padrão.
  cursorType: 'pointer',
  /*
   * Mobile first: campos e botões no tamanho md por padrão.
   * Inputs md têm fonte de 16px (abaixo disso o Safari do iOS dá zoom ao focar) e 42px de altura (bom para toque).
   */
  // Objetos simples (sem Component.extend) para não puxar componentes não usados para o bundle.
  components: {
    Button: { defaultProps: { size: 'md' } },
    TextInput: { defaultProps: { size: 'md' } },
    PasswordInput: { defaultProps: { size: 'md' } },
    PinInput: { defaultProps: { size: 'md' } },
    NumberInput: { defaultProps: { size: 'md' } },
    Textarea: { defaultProps: { size: 'md' } },
    Select: { defaultProps: { size: 'md' } },
    MultiSelect: { defaultProps: { size: 'md' } },
    Autocomplete: { defaultProps: { size: 'md' } },
    TagsInput: { defaultProps: { size: 'md' } },
    PillsInput: { defaultProps: { size: 'md' } },
  },
});

/** Chave do localStorage onde o Mantine guarda a escolha de tema (claro/escuro). */
export const COLOR_SCHEME_KEY = 'smarthub.color-scheme';
