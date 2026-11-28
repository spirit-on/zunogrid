import { PASSWORD_MIN_LENGTH, RESET_CODE_LENGTH } from '@smarthub/shared';

export function validateEmail(value: string) {
  if (!value.trim()) return 'Informe seu e-mail';
  return /^\S+@\S+\.\S+$/.test(value.trim()) ? null : 'E-mail inválido';
}

export function validateNewPassword(value: string) {
  return value.length >= PASSWORD_MIN_LENGTH ? null : `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`;
}

export function validateResetCode(value: string) {
  return new RegExp(`^\\d{${RESET_CODE_LENGTH}}$`).test(value) ? null : `Digite os ${RESET_CODE_LENGTH} dígitos do código`;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
