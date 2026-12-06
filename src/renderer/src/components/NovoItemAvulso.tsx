import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { mesRefLabel } from '../lib/utils'
import { PADRAO_LABEL, TIPO_RECEITA_LABEL } from '../pages/Catalogo'

interface Categoria { id: number; nome: string }

/** Cadastro de um gasto (ou entrada) que acontece **neste mês e só nele**.
 *
 *  Os campos são os mesmos do Catálogo de propósito: o item entra lá de
 *  verdade, e vai precisar de categoria e palavras-chave para o batimento
 *  reconhecê-lo no extrato igual a qualquer outro.
 *
 *  As duas diferenças estão fixas, não são escolha:
 *  - nasce **não recorrente**, então não abre previsão nos outros meses;
 *  - o valor digitado vale **só neste `mesRef`** — não vira `valor_padrao`,
 *    que valeria para todo mês.
 */
export function NovoItemAvulso({ natureza, mesRef, onFechar, onCriado }: {
  natureza: 'despesa' | 'receita'
  mesRef: string
  onFechar: () => void
  onCriado: () => void
}) {
  const ehReceita = natureza === 'receita'

  const [nome, setNome] = useState('')
  const [valor, setValor] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [dia, setDia] = useState('')
  const [tipo, setTipo] = useState('outra')
  const [tipoValor, setTipoValor] = useState('variavel')
  const [padrao, setPadrao] = useState('variavel_nao_sazonal')
  const [variosPorMes, setVariosPorMes] = useState(false)
  const [palavrasChave, setPalavrasChave] = useState('')

  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const nomeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.categorias.list().then(setCategorias).catch(() => { /* o campo é opcional */ })
    nomeRef.current?.focus()
  }, [])

  // Esc fecha. Sem isso o único jeito de sair é acertar o botão, e um modal
  // que prende o usuário é pior que não existir.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFechar])

  const valorNum = parseFloat(valor.replace(/\./g, '').replace(',', '.'))
  const podeSalvar = nome.trim().length > 0 && !isNaN(valorNum) && valorNum >= 0 && !salvando

  async function salvar() {
    if (!podeSalvar) return
    setErro('')
    setSalvando(true)
    try {
      const keywords = palavrasChave.split(',').map(k => k.trim().toLowerCase()).filter(Boolean)
      const diaNum = dia ? Number(dia) : null
      const res = await api.lancamentos.itemAvulso({
        natureza,
        mes_ref: mesRef,
        nome: nome.trim(),
        valor: valorNum,
        categoria_id: categoriaId ? Number(categoriaId) : null,
        tipo_valor: tipoValor,
        padrao_variabilidade: padrao,
        varios_por_mes: variosPorMes,
        regras_match: JSON.stringify({
          palavras_chave: keywords, faixa_valor: null, janela_dias: 5, banco: null
        }),
        ...(ehReceita ? { dia_recebimento: diaNum, tipo } : { dia_vencimento: diaNum }),
      })
      if (!res.ok) { setErro(res.msg || 'Não consegui criar'); return }
      onCriado()
    } catch (e) {
      // o backend recusa em alguns casos (item já recorrente, mês já
      // movimentado) e a mensagem explica o que fazer — não pode sumir
      let msg = String(e)
      try { msg = JSON.parse(msg.replace(/^Error:\s*/, '')).msg ?? msg } catch { /* não era JSON */ }
      setErro(msg)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-20"
      onClick={onFechar}>
      <div className="bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl w-[34rem] max-h-[80vh] overflow-auto"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); salvar() } }}>
        <div className="px-5 py-4 border-b border-zinc-800">
          <h2 className="text-base font-semibold text-zinc-100">
            Nova {ehReceita ? 'receita' : 'despesa'} em {mesRefLabel(mesRef)}
          </h2>
          <p className="text-xs text-zinc-500 mt-1">
            Entra no catálogo como <strong className="text-zinc-400">não recorrente</strong>: não abre
            previsão nos outros meses, e o valor abaixo vale só em {mesRefLabel(mesRef)}.
          </p>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div className="flex gap-3">
            <Campo label="Nome" className="flex-1">
              <input ref={nomeRef} value={nome} onChange={e => setNome(e.target.value)}
                placeholder={ehReceita ? 'ex: reembolso consulta' : 'ex: conserto do portão'}
                className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500" />
            </Campo>
            <Campo label={`Valor em ${mesRefLabel(mesRef)}`}>
              <input value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00"
                className="w-28 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 tabular-nums text-right outline-none focus:border-emerald-500" />
            </Campo>
          </div>

          <div className="flex gap-3 flex-wrap">
            <Campo label="Categoria">
              <select value={categoriaId} onChange={e => setCategoriaId(e.target.value)}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500">
                <option value="">—</option>
                {categorias.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </Campo>
            {ehReceita && (
              <Campo label="Tipo">
                <select value={tipo} onChange={e => setTipo(e.target.value)}
                  title="Decide se o valor conta como renda do mês. Resgate, estorno e transferência não contam."
                  className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500">
                  {Object.entries(TIPO_RECEITA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Campo>
            )}
            <Campo label={ehReceita ? 'Dia receb.' : 'Dia venc.'}>
              <input value={dia} onChange={e => setDia(e.target.value)} placeholder="—"
                title="Opcional. Serve para a tela avisar do que vence e ainda não aconteceu."
                className="w-14 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 text-center outline-none focus:border-emerald-500" />
            </Campo>
            <Campo label="Tipo valor">
              <select value={tipoValor} onChange={e => setTipoValor(e.target.value)}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500">
                <option value="variavel">Variável</option>
                <option value="fixo">Fixo</option>
              </select>
            </Campo>
            <Campo label="Padrão">
              <select value={padrao} onChange={e => setPadrao(e.target.value)}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500">
                {Object.entries(PADRAO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Campo>
          </div>

          <Campo label="Palavras-chave (separadas por vírgula)">
            <input value={palavrasChave} onChange={e => setPalavrasChave(e.target.value)}
              placeholder="ex: portao, serralheria"
              title="Como o batimento vai reconhecer esta linha no extrato. Sem elas, dá para associar à mão na importação."
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 outline-none focus:border-emerald-500" />
          </Campo>

          <label className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer"
            title="Marque se este mesmo item pode aparecer mais de uma vez no extrato deste mês.">
            <input type="checkbox" checked={variosPorMes}
              onChange={e => setVariosPorMes(e.target.checked)} className="rounded" />
            Pode acontecer mais de uma vez neste mês
          </label>

          {erro && <p className="text-sm text-red-400">{erro}</p>}
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 flex items-center justify-end gap-2">
          <button onClick={onFechar}
            className="px-3 py-1.5 rounded-md border border-zinc-700 text-zinc-300 text-sm hover:border-zinc-500 transition-colors">
            Cancelar
          </button>
          <button onClick={salvar} disabled={!podeSalvar}
            className="px-4 py-1.5 rounded-md bg-emerald-600 text-white text-sm font-medium disabled:opacity-40 hover:bg-emerald-500 transition-colors">
            {salvando ? 'Criando...' : 'Criar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Campo({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="block text-[11px] uppercase tracking-wide text-zinc-500 mb-1">{label}</label>
      {children}
    </div>
  )
}
