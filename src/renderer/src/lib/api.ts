const BASE = ''  // same origin (Flask serves both frontend and API)

// Sem timeout, uma chamada que nunca responde deixa a tela presa pra
// sempre no estado "carregando" — foi o que aconteceu quando a rede
// travava o backend por 20s+ e a tela de email ficava em branco. Com
// timeout a chamada falha e a tela consegue mostrar o erro e oferecer
// "tentar de novo". Exceção: conectar/finalizar espera o login no
// navegador e por isso passa timeoutMs: 0 (sem limite).
const DEFAULT_TIMEOUT_MS = 20_000

async function comTimeout(url: string, init: RequestInit, timeoutMs: number) {
  if (!timeoutMs) return fetch(url, init)
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error(`A resposta demorou mais de ${Math.round(timeoutMs / 1000)}s — o app pode estar sem conexão.`)
    }
    throw e
  } finally {
    clearTimeout(t)
  }
}

async function get(path: string, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const r = await comTimeout(BASE + path, {}, timeoutMs)
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

async function post(path: string, body?: unknown, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const r = await comTimeout(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined
  }, timeoutMs)
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

async function patch(path: string, body: unknown) {
  const r = await fetch(BASE + path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

export const api = {
  lancamentos: {
    list: (mes: string) => get(`/api/lancamentos?mes=${mes}`),
    update: (id: number, fields: Record<string, unknown>) => patch(`/api/lancamentos/${id}`, fields),
    resumo: (mes: string) => get(`/api/resumo?mes=${mes}`),
    consolidado: (mes: string) => get(`/api/consolidado?mes=${mes}`),
    // item não recorrente criado pelo Mês Atual, com valor valendo só naquele
    // mês (doc 14). Cria o item no catálogo e fixa o valor do mês de uma vez.
    itemAvulso: (payload: {
      natureza: 'despesa' | 'receita'; mes_ref: string; nome: string; valor: number
      categoria_id?: number | null; tipo_valor?: string; padrao_variabilidade?: string
      varios_por_mes?: boolean; regras_match?: string
      dia_vencimento?: number | null; dia_recebimento?: number | null; tipo?: string
    }) => post('/api/mes/item-avulso', payload),
    // "este item não acontece neste mês" — reversível com cancelado: false
    cancelarNoMes: (payload: {
      natureza: 'despesa' | 'receita'; item_id: number; mes_ref: string; cancelado: boolean
    }) => post('/api/lancamentos/cancelar-no-mes', payload)
  },
  projecao: {
    /** Corrige a projeção de um item num mês. `valor: null` apaga a correção e
     *  devolve o item para o cálculo automático — zero NÃO apaga, zero é a
     *  correção que diz "não vai acontecer". */
    manual: (natureza: 'despesa' | 'receita', itemId: number, mes: string, valor: number | null) =>
      post('/api/projecao/manual', { natureza, item_id: itemId, mes_ref: mes, valor })
  },
  resgates: {
    // mes vazio deixa o servidor usar a competencia de hoje
    plano: (mes: string) => get('/api/resgates/plano' + (mes ? `?mes=${mes}` : ''))
  },
  config: {
    get: () => get('/api/config'),
    set: (data: Record<string, unknown>) => post('/api/config', data)
  },
  receitas: {
    list: () => get('/api/receitas/catalogo'),
    tipos: () => get('/api/receitas/tipos'),
    upsert: (data: Record<string, unknown>) => post('/api/receitas/catalogo', data),
    toggleAtivo: (id: number) => post(`/api/receitas/catalogo/${id}/toggle`)
  },
  catalogo: {
    list: () => get('/api/catalogo'),
    upsert: (data: Record<string, unknown>) => post('/api/catalogo', data),
    toggleAtivo: (id: number) => post(`/api/catalogo/${id}/toggle`),
    importarAmostra: (fonte: { file: File } | { texto: string }) => {
      const fd = new FormData()
      if ('file' in fonte) fd.append('file', fonte.file)
      else fd.append('texto', fonte.texto)
      return fetch('/api/catalogo/importar/amostra', { method: 'POST', body: fd }).then(r => r.json())
    },
    importarAnalisar: (fonte: { file: File } | { texto: string }, colNome: number, colCategoria: number | null, colValor: number | null, temCabecalho: boolean) => {
      const fd = new FormData()
      if ('file' in fonte) fd.append('file', fonte.file)
      else fd.append('texto', fonte.texto)
      fd.append('col_nome', String(colNome))
      if (colCategoria !== null) fd.append('col_categoria', String(colCategoria))
      if (colValor !== null) fd.append('col_valor', String(colValor))
      fd.append('tem_cabecalho', String(temCabecalho))
      return fetch('/api/catalogo/importar/analisar', { method: 'POST', body: fd }).then(r => r.json())
    },
    importarConfirmar: (plano: unknown) => post('/api/catalogo/importar/confirmar', plano)
  },
  investimentos: {
    listar: (data?: string) => get('/api/investimentos' + (data ? `?data=${data}` : '')),
    datas: () => get('/api/investimentos/datas'),
    // a valorização vai à rede buscar CDI, IPCA e cotações: sem timeout curto
    atualizar: () => post('/api/investimentos/atualizar', undefined, 120_000),
    memoria: (id: number) => get(`/api/investimentos/${id}/memoria`),
    // extrato mensal do produto: lê os resgates e ajusta a posição
    extratoPreview: (file: File, produto: string) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('produto', produto)
      return fetch('/api/investimentos/movimentos/preview', { method: 'POST', body: fd }).then(r => r.json())
    },
    extratoConfirmar: (file: File, produto: string, metodo: string) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('produto', produto)
      fd.append('metodo', metodo)
      return fetch('/api/investimentos/movimentos/confirmar', { method: 'POST', body: fd }).then(r => r.json())
    },
    movimentos: (ini?: string, fim?: string) =>
      get('/api/investimentos/movimentos' + (ini && fim ? `?ini=${ini}&fim=${fim}` : '')),
    excluirMovimento: (id: number) =>
      fetch(`/api/investimentos/movimentos/${id}`, { method: 'DELETE' }).then(r => r.json()),
    importar: (file: File) => {
      const fd = new FormData()
      fd.append('file', file)
      return fetch('/api/investimentos/importar', { method: 'POST', body: fd }).then(r => r.json())
    }
  },
  categorias: {
    list: () => get('/api/categorias')
  },
  cartoes: {
    // o PDF inteiro vai para o servidor: parse, categorização e conferência
    // acontecem lá. A chamada à IA leva alguns segundos por fatura, então o
    // timeout padrão de 20s não serve — uma fatura de 187 lançamentos estoura.
    importarPreview: (file: File, ia = true) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('ia', ia ? '1' : '0')
      return fetch('/api/cartoes/importar/preview', { method: 'POST', body: fd }).then(r => r.json())
    },
    importarConfirmar: (file: File, ia = true, rotulo = '', forcar = false) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('ia', ia ? '1' : '0')
      if (rotulo) fd.append('rotulo', rotulo)
      if (forcar) fd.append('forcar', '1')
      return fetch('/api/cartoes/importar/confirmar', { method: 'POST', body: fd }).then(r => r.json())
    },
    faturas: () => get('/api/cartoes/faturas'),
    excluirFatura: (id: number) =>
      fetch(`/api/cartoes/faturas/${id}`, { method: 'DELETE' }).then(r => r.json()),
    itens: (mesRef?: string) => get('/api/cartoes/itens' + (mesRef ? `?mes_ref=${mesRef}` : '')),
    analise: (mesRef?: string) => get('/api/cartoes/analise' + (mesRef ? `?mes_ref=${mesRef}` : '')),
    // monta o dossiê e pede conselho à IA: passa dos 20s padrão com folga
    sugestoes: (mesRef?: string) =>
      get('/api/cartoes/sugestoes' + (mesRef ? `?mes_ref=${mesRef}` : ''), 180_000),
    // a alavanca de economia de cada categoria, e as metas por segmento
    estrategias: () => get('/api/cartoes/estrategias'),
    salvarEstrategia: (e: {
      categoria: string; alavanca: string; segmentacao: string
      limite_ticket?: number | null; observacao?: string | null
    }) => post('/api/cartoes/estrategias', e),
    // valor null apaga a meta
    salvarMeta: (m: {
      categoria: string; segmento: string; tipo: string; valor: number | null
      tatica?: string | null
    }) => post('/api/cartoes/metas', m),
    salvarLocal: (l: { padrao: string; local: string | null; evidencia?: string }) =>
      post('/api/cartoes/locais', l),
    // corrigir a categoria ensina uma regra que vale nas próximas faturas
    recategorizar: (id: number, categoria: string, aprender = true) =>
      post(`/api/cartoes/itens/${id}/categoria`, { categoria, aprender })
  },
  importacao: {
    // sem mês: a competência de cada lançamento sai da data dele, no servidor,
    // e a resposta traz em `meses` quais o extrato cobriu
    enviar: (file: File, banco: string) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('banco', banco)
      return fetch('/api/importacao', { method: 'POST', body: fd }).then(r => r.json())
    }
  },
  batimento: {
    // mesRef vazio deixa o servidor usar a competência de hoje pela regra do corte
    rodar: (mesRef: string) => post('/api/batimento', { mes_ref: mesRef }),
    confirmar: (mesRef: string, pares: {
      natureza: 'despesa' | 'receita'; transacao_id: number
      item_id: number; item_id_sugerido: number | null
    }[]) => post('/api/batimento/confirmar', { mes_ref: mesRef, pares }),
    corrigir: (mesRef: string, transacaoId: number, despesaId: number) =>
      post('/api/batimento/corrigir', { mes_ref: mesRef, transacao_id: transacaoId, despesa_id: despesaId }),
    resetar: (mesRef: string) => post('/api/batimento/resetar', { mes_ref: mesRef })
  },
  transacoes: {
    list: (mes: string) => get(`/api/transacoes?mes=${mes}`)
  },
  email: {
    status: () => get('/api/email/status'),
    conectarIniciar: () => post('/api/email/conectar/iniciar'),
    // espera você confirmar o login no navegador — pode levar minutos
    conectarFinalizar: () => post('/api/email/conectar/finalizar', undefined, 0),
    buscarIniciar: (dataIni: string, dataFim: string) => post('/api/email/buscar/iniciar', { data_ini: dataIni, data_fim: dataFim }),
    buscarStatus: () => get('/api/email/buscar/status'),
    buscarCancelar: () => post('/api/email/buscar/cancelar'),
    // `substituir` só vai quando o usuário resolveu um conflito na tela: sem
    // ele, o backend recusa trocar um código já gravado em outro mês/despesa.
    // Timeout maior que o padrão: um carnê confirmado de uma vez grava dezenas
    // de lançamentos numa requisição só.
    associarLote: (itens: {
      despesa_id: number; mes_ref: string; linha_digitavel: string | null; tipo_codigo: string | null
      valor: string | null; remetente: string; substituir?: boolean
    }[]) => post('/api/email/associar/lote', { itens }, 60_000)
  }
}
