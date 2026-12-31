// Leitura do resumo do node --test e veredito de cada suíte da regressão (T83, auditoria A2).
// Fica separado de regressao.mjs porque aquele arquivo roda tudo ao ser importado.

// Suítes em que pular teste esconde prova (backup, discovery, servidor no Termux): pulado = vermelho.
// O painel fica de fora: console.test.mjs pula o teste de link simbólico no Windows sem privilégio (roda no A13).
export const CRITICAS = [/^tools\/server/, /^server\/termux/];

/** Lê o resumo do node --test, no formato spec ("ℹ tests 5") ou TAP ("# tests 5", Node 22 sem terminal), e os nomes dos que falharam.
 *  Sem resumo nenhum falha alto: NaN deixava o CI vermelho sem dizer por quê (T118). */
export function resumoNodeTest(out) {
  const n = k => {
    const m = out.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)`, 'm'));
    if (!m) throw new Error('resumo do node --test não encontrado');
    return Number(m[1]);
  };
  const resumo = { testes: n('tests'), passou: n('pass'), falhou: n('fail'), pulados: n('skipped'), cancelados: n('cancelled') };
  const nomes = [...out.matchAll(/^\s*✖ (.+?) \(\d/gm)].map(m => m[1]).filter(s => s !== 'failing tests:');
  const tapFalhas = [...out.matchAll(/^\s*not ok \d+ - (.+?)(?: # .*)?$/gm)].map(m => m[1].trim());
  return { ...resumo, falhas: [...new Set([...nomes, ...tapFalhas])].slice(0, 20) };
}

/** Verde só se terminou no prazo, saiu com 0, nada falhou, rodou algo e (em suíte crítica) nada foi pulado. */
export function veredito(r, s, nome) {
  if (r.travou) return { ok: false, motivo: 'travou' };
  if (r.code !== 0) return { ok: false, motivo: `código de saída ${r.code}` };
  if (s.falhou !== 0) return { ok: false, motivo: `${s.falhou} falha(s)` };
  if (!(s.testes > 0)) return { ok: false, motivo: 'nenhum teste rodou' };
  if (s.pulados > 0 && CRITICAS.some(re => re.test(nome))) return { ok: false, motivo: `${s.pulados} teste(s) pulado(s) em suíte crítica` };
  return { ok: true, motivo: '' };
}

/** Suíte morta pelo prazo não imprime resumo: diagnóstico claro em vez de "resumo não encontrado". null se não travou. */
export function resumoDeTravada(r, limiteMs) {
  if (!r.travou) return null;
  return `estourou ${limiteMs / 1000} s (limite do prazo; sem resumo do node --test) · rodou ${(r.ms / 1000).toFixed(1)} s`;
}
