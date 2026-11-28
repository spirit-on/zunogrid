import { onlyDigits } from '@smarthub/shared';

export interface CepAddress {
  street: string;
  district: string;
  city: string;
  state: string;
}

/**
 * Consulta o CEP na ViaCEP (serviço público e gratuito, chamado direto do navegador).
 * Devolve null se o CEP não existir ou se o serviço não responder — o preenchimento é só uma ajuda.
 */
export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, string | boolean>;
    if (data.erro) return null;
    return {
      street: String(data.logradouro ?? ''),
      district: String(data.bairro ?? ''),
      city: String(data.localidade ?? ''),
      state: String(data.uf ?? ''),
    };
  } catch {
    return null;
  }
}
