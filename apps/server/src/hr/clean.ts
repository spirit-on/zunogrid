import {
  HR_DEGREES,
  HR_LIMITS,
  HR_LINK_KINDS,
  emptyHrPersonal,
  emptyHrProfessional,
  type HrAllocation,
  type HrPersonal,
  type HrProfessional,
} from '@smarthub/shared';
import { PublicError } from '../lib/errors';

/** Limpeza e conferência do perfil profissional, dos dados pessoais e das alocações do RH. */

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function clip(value: unknown, max: number, what: string, multiline = false): string {
  const raw = String(value ?? '');
  const t = (multiline ? raw.replace(/\r\n/g, '\n') : raw.replace(/\s+/g, ' ')).trim();
  if (t.length > max) throw new PublicError(`${what} com no máximo ${max} caracteres.`);
  return t;
}

const month = (value: unknown, what: string) => {
  const t = String(value ?? '').trim();
  if (t && !MONTH.test(t)) throw new PublicError(`${what}: use mês e ano.`);
  return t;
};

function list<T>(value: unknown, max: number, what: string): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new PublicError('Requisição inválida.');
  if (value.length > max) throw new PublicError(`No máximo ${max} ${what}.`);
  return value as T[];
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function cleanProfessional(value: unknown): HrProfessional {
  const d = obj(value);
  const seen = new Set<string>();
  const skills = list<unknown>(d.skills, HR_LIMITS.skills, 'skills')
    .map((s) => {
      const o = obj(s);
      const level = Number(o.level);
      return { name: clip(o.name, HR_LIMITS.text, 'A skill'), level: (level >= 1 && level <= 4 ? Math.round(level) : 1) as 1 | 2 | 3 | 4 };
    })
    .filter((s) => s.name && !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()));
  const education = list<unknown>(d.education, HR_LIMITS.education, 'formações')
    .map((e) => {
      const o = obj(e);
      const degree = HR_DEGREES.find((g) => g.value === o.degree)?.value ?? 'CURSO';
      return { institution: clip(o.institution, HR_LIMITS.text, 'A instituição'), course: clip(o.course, HR_LIMITS.text, 'O curso'), degree, start: month(o.start, 'Início'), end: month(o.end, 'Fim') };
    })
    .filter((e) => e.institution || e.course);
  const experience = list<unknown>(d.experience, HR_LIMITS.experience, 'experiências')
    .map((e) => {
      const o = obj(e);
      return {
        company: clip(o.company, HR_LIMITS.text, 'A empresa'),
        role: clip(o.role, HR_LIMITS.text, 'O cargo'),
        start: month(o.start, 'Início'),
        end: month(o.end, 'Fim'),
        description: clip(o.description, HR_LIMITS.description, 'A descrição', true),
      };
    })
    .filter((e) => e.company || e.role);
  const links = list<unknown>(d.links, HR_LIMITS.links, 'links')
    .map((l) => {
      const o = obj(l);
      const url = clip(o.url, HR_LIMITS.url, 'O link');
      if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new PublicError('Links começam com https://');
      return { kind: HR_LINK_KINDS.find((k) => k.value === o.kind)?.value ?? 'OUTRO', url };
    })
    .filter((l) => l.url);
  return { about: clip(d.about, HR_LIMITS.about, 'O resumo', true), skills, education, experience, links };
}

export function cleanPersonal(value: unknown): HrPersonal {
  const d = obj(value);
  const a = obj(d.address);
  const personalEmail = clip(d.personalEmail, 254, 'O e-mail pessoal').toLowerCase();
  if (personalEmail && !EMAIL.test(personalEmail)) throw new PublicError('E-mail pessoal inválido.');
  const zip = String(a.zip ?? '').replace(/\D/g, '');
  if (zip && zip.length !== 8) throw new PublicError('CEP com 8 dígitos.');
  const state = clip(a.state, 2, 'A UF').toUpperCase();
  return {
    personalEmail,
    personalPhone: clip(d.personalPhone, HR_LIMITS.phone, 'O telefone pessoal'),
    address: {
      zip,
      street: clip(a.street, HR_LIMITS.text, 'A rua'),
      number: clip(a.number, 20, 'O número'),
      complement: clip(a.complement, HR_LIMITS.text, 'O complemento'),
      district: clip(a.district, HR_LIMITS.text, 'O bairro'),
      city: clip(a.city, HR_LIMITS.text, 'A cidade'),
      state,
    },
    emergencyName: clip(d.emergencyName, HR_LIMITS.name, 'O contato de emergência'),
    emergencyPhone: clip(d.emergencyPhone, HR_LIMITS.phone, 'O telefone de emergência'),
    emergencyRelation: clip(d.emergencyRelation, 40, 'O parentesco'),
  };
}

export function cleanAllocations(value: unknown, projectIds: Set<string>): HrAllocation[] {
  const seen = new Set<string>();
  return list<unknown>(value, HR_LIMITS.allocations, 'projetos')
    .map((v) => {
      const o = obj(v);
      const projectId = String(o.projectId ?? '');
      if (!projectIds.has(projectId)) throw new PublicError('Projeto não encontrado.');
      const raw = o.percent;
      const percent = raw === null || raw === undefined || raw === '' ? null : Math.round(Number(raw));
      if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) throw new PublicError('Dedicação entre 0 e 100%.');
      return { projectId, role: clip(o.role, HR_LIMITS.text, 'O papel'), percent };
    })
    .filter((a) => !seen.has(a.projectId) && seen.add(a.projectId));
}

export function parseJson<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export const professionalOf = (json: string): HrProfessional => ({ ...emptyHrProfessional(), ...parseJson<Partial<HrProfessional>>(json, {}) });
export const personalOf = (json: string): HrPersonal => {
  const p = parseJson<Partial<HrPersonal>>(json, {});
  const base = emptyHrPersonal();
  return { ...base, ...p, address: { ...base.address, ...(p.address ?? {}) } };
};
