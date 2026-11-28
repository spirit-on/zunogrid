import {
  ENTITY_KEY_PATTERN,
  ENTITY_LOGO_MAX_CHARS,
  ENTITY_LOGO_PATTERN,
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_NAME_MIN_LENGTH,
  type EntityInput,
} from '@smarthub/shared';
import { PublicError } from '../lib/errors';
import { requireObject } from './validate';

/** Valida nome, chave e logo de organização ou projeto. */
export function parseEntityInput(value: unknown): EntityInput {
  const data = requireObject(value);

  const name = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < ENTITY_NAME_MIN_LENGTH || name.length > ENTITY_NAME_MAX_LENGTH) {
    throw new PublicError(`O nome precisa ter entre ${ENTITY_NAME_MIN_LENGTH} e ${ENTITY_NAME_MAX_LENGTH} caracteres.`);
  }

  const key = typeof data.key === 'string' ? data.key.trim().toUpperCase() : '';
  if (!new RegExp(ENTITY_KEY_PATTERN).test(key)) {
    throw new PublicError('A chave deve começar com letra e ter de 2 a 10 letras ou números, sem espaços.');
  }

  let logo: string | null = null;
  if (data.logo !== null && data.logo !== undefined && data.logo !== '') {
    if (typeof data.logo !== 'string' || data.logo.length > ENTITY_LOGO_MAX_CHARS) {
      throw new PublicError('A imagem do logo é grande demais. Escolha outra.');
    }
    if (!new RegExp(ENTITY_LOGO_PATTERN).test(data.logo)) {
      throw new PublicError('Formato de logo não suportado. Use PNG, JPEG ou WebP.');
    }
    logo = data.logo;
  }

  return { name, key, logo };
}
