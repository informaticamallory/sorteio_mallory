import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { requisitar } from '../api'
import { ROTULO_PAPEL, useAuth } from '../auth'
import Casca, { type ItemMenu } from '../componentes/Casca'
import Icone from '../componentes/Icone'
import { Aviso, Carregando, Modal, Vazio } from '../componentes/ui'
import type { Evento } from '../types'

export default function Eventos() {
  const { usuario, pode } = useAuth()
  const navegar = useNavigate()
  // "Todos os eventos" no menu pede a lista: não pular direto para o único evento.
  const pediuLista = (useLocation().state as { lista?: boolean } | null)?.lista === true
  const [eventos, setEventos] = useState<Evento[] | null>(null)
  const [erro, setErro] = useState('')
  const [criando, setCriando] = useState(false)
  const [nome, setNome] = useState('')
  const [empresa, setEmpresa] = useState('')
  // Evento novo a partir de outro: participantes e configuração.
  const [copiarDe, setCopiarDe] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [editando, setEditando] = useState<{ id: number; nome: string; empresa: string; teste: boolean } | null>(null)
  const [excluindo, setExcluindo] = useState<Evento | null>(null)
  const [confirmacao, setConfirmacao] = useState('')
  // Evento de teste: confirmação de que os sorteios, entregas e notificações vão junto.
  const [apagarSorteios, setApagarSorteios] = useState(false)
  const [aviso, setAviso] = useState('')
  // Ambiente de teste: cópia do evento para ensaiar os sorteios.
  const [copiando, setCopiando] = useState<Evento | null>(null)

  useEffect(() => {
    setConfirmacao('')
    setApagarSorteios(false)
  }, [excluindo])

  async function salvarEdicao(e: React.FormEvent) {
    e.preventDefault()
    if (!editando) return
    setSalvando(true)
    setErro('')
    try {
      await requisitar(`/api/events/${editando.id}`, {
        metodo: 'PATCH',
        corpo: {
          nome: editando.nome.trim(),
          empresa_nome: editando.empresa.trim(),
          // Só o admin marca evento de teste (o servidor confere de novo).
          ...(pode('gerenciar_eventos') ? { evento_teste: editando.teste } : {}),
        },
      })
      setEditando(null)
      await carregar()
    } catch (erroSalvar) {
      setErro(erroSalvar instanceof Error ? erroSalvar.message : 'Falha ao salvar o evento')
    } finally {
      setSalvando(false)
    }
  }

  async function excluir(e: React.FormEvent) {
    e.preventDefault()
    if (!excluindo) return
    setSalvando(true)
    setErro('')
    try {
      await requisitar(`/api/events/${excluindo.id}`, {
        metodo: 'DELETE',
        corpo: { nome_confirmacao: confirmacao.trim(), apagar_sorteios: apagarSorteios },
      })
      setAviso(`Evento “${excluindo.nome}” excluído.`)
      setExcluindo(null)
      await carregar()
    } catch (erroExcluir) {
      setExcluindo(null)
      setErro(erroExcluir instanceof Error ? erroExcluir.message : 'Falha ao excluir o evento')
    } finally {
      setSalvando(false)
    }
  }

  async function criarAmbienteTeste() {
    if (!copiando) return
    setSalvando(true)
    setErro('')
    try {
      const copia = await requisitar<Evento>(`/api/events/${copiando.id}/ambiente-teste`, { metodo: 'POST' })
      setCopiando(null)
      navegar(`/eventos/${copia.id}`)
    } catch (erroCopia) {
      setCopiando(null)
      setErro(erroCopia instanceof Error ? erroCopia.message : 'Falha ao criar o ambiente de teste')
    } finally {
      setSalvando(false)
    }
  }

  async function carregar() {
    try {
      setEventos(await requisitar<Evento[]>('/api/events'))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar eventos')
    }
  }

  useEffect(() => {
    void carregar()
  }, [])

  async function criar(e: React.FormEvent) {
    e.preventDefault()
    setSalvando(true)
    setErro('')
    try {
      const evento = await requisitar<Evento>('/api/events', {
        metodo: 'POST',
        corpo: {
          nome: nome.trim(),
          empresa_nome: empresa.trim(),
          ...(copiarDe ? { copiar_de: Number(copiarDe) } : {}),
        },
      })
      navegar(`/eventos/${evento.id}/configuracao`)
    } catch (erroCriar) {
      setErro(erroCriar instanceof Error ? erroCriar.message : 'Falha ao criar o evento')
    } finally {
      setSalvando(false)
    }
  }

  // Equipe que não administra eventos e só tem um evento: vai direto à
  // própria tela (Operador -> Sorteio, Recepção -> Credenciamento).
  if (eventos?.length === 1 && !pode('criar_eventos') && !pediuLista) {
    return <Navigate to={`/eventos/${eventos[0].id}`} replace />
  }

  /** Nome do evento com as etiquetas (Demonstração, Teste). */
  const nomeEvento = (evento: Evento) => (
    <>
      <Link to={`/eventos/${evento.id}`} className="font-medium text-slate-900 hover:text-marca-700 hover:underline">
        {evento.nome}
      </Link>
      {evento.demo && (
        <span className="etiqueta ml-2 bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200">Demonstração</span>
      )}
      {evento.evento_teste && (
        <span
          className="etiqueta ml-2 bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200"
          title="Evento de teste: não aparece no portal do colaborador"
        >
          Teste
        </span>
      )}
    </>
  )

  const botaoExcluir = (evento: Evento) =>
    pode('gerenciar_eventos') && (
      <button
        type="button"
        className="btn border border-rose-200 bg-white px-2.5 text-rose-700 hover:bg-rose-50"
        title="Excluir evento (só sem sorteios)"
        aria-label={`Excluir ${evento.nome}`}
        onClick={() => setExcluindo(evento)}
      >
        <Icone nome="excluir" />
      </button>
    )

  /** Telão, Editar e Ambiente de teste. No cartão do celular, com o texto e o Excluir no fim. */
  const acoesEvento = (evento: Evento, cartao: boolean) => (
    <>
      {pode('controlar_telao') && (
        <a href={`/telao/${evento.telao_token}`} target="_blank" rel="noreferrer" className="btn-sutil">
          <Icone nome="telao" />
          <span className={cartao ? '' : 'hidden sm:inline'}>Telão</span>
        </a>
      )}
      {pode('configurar_evento') && (
        <button
          type="button"
          className="btn-sutil"
          title="Editar nome e empresa"
          onClick={() =>
            setEditando({
              id: evento.id,
              nome: evento.nome,
              empresa: evento.empresa_nome ?? '',
              teste: evento.evento_teste ?? false,
            })
          }
        >
          <Icone nome="editar" />
          <span className={cartao ? '' : 'hidden sm:inline'}>Editar</span>
        </button>
      )}
      {pode('gerenciar_eventos') && !evento.evento_teste && (
        <button
          type="button"
          className="btn-sutil text-marca-700"
          title="Cria uma cópia deste evento para ensaiar os sorteios (o evento real não muda)"
          onClick={() => setCopiando(evento)}
        >
          <Icone nome="copiar" />
          <span className={cartao ? '' : 'hidden 2xl:inline'}>Ambiente de teste</span>
        </button>
      )}
      {cartao && (
        <>
          <span className="flex-1" />
          {botaoExcluir(evento)}
        </>
      )}
    </>
  )

  const itens: ItemMenu[] = [{ para: '/eventos', rotulo: 'Eventos', icone: 'eventos', fim: true }]
  if (pode('acompanhar_credenciamento')) itens.push({ para: '/recepcao', rotulo: 'Check-in', icone: 'cracha' })
  if (pode('gerenciar_usuarios')) itens.push({ para: '/usuarios', rotulo: 'Usuários', icone: 'usuarios' })

  return (
    <Casca
      itens={itens}
      titulo="Eventos"
      subtitulo={usuario ? `${usuario.nome} · ${ROTULO_PAPEL[usuario.papel]}` : undefined}
      acoes={
        pode('criar_eventos') && (
          <button type="button" className="btn-primario" onClick={() => setCriando(true)}>
            Novo evento
          </button>
        )
      }
    >
      <div className="space-y-4">
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}

        {eventos === null ? (
          <Carregando />
        ) : eventos.length === 0 ? (
          <Vazio
            titulo="Nenhum evento cadastrado"
            descricao="Crie o primeiro evento para começar a cadastrar participantes e prêmios."
          />
        ) : (
          <>
            {/* Celular e tablet: um cartão por evento (a tabela não cabe na largura). */}
            <ul className="space-y-2 md:hidden">
              {eventos.map((evento) => (
                <li key={evento.id} className="cartao p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">{nomeEvento(evento)}</div>
                    <Link to={`/eventos/${evento.id}`} className="btn-neutro h-9 shrink-0 px-3">
                      Abrir
                    </Link>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {evento.empresa_nome || 'Sem empresa'} · criado em{' '}
                    {new Date(`${evento.criado_em}Z`).toLocaleDateString('pt-BR')}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
                    {acoesEvento(evento, true)}
                  </div>
                </li>
              ))}
            </ul>

            <div className="cartao hidden overflow-x-auto md:block">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Evento</th>
                  <th>Empresa</th>
                  <th className="hidden xl:table-cell">Criado em</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((evento) => (
                  <tr key={evento.id}>
                    <td>{nomeEvento(evento)}</td>
                    <td className="text-slate-600">{evento.empresa_nome || '—'}</td>
                    <td className="hidden text-slate-600 xl:table-cell">
                      {new Date(`${evento.criado_em}Z`).toLocaleDateString('pt-BR')}
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        {acoesEvento(evento, false)}
                        {/* A rota índice do evento abre a primeira tela do perfil. */}
                        <Link to={`/eventos/${evento.id}`} className="btn-neutro">
                          Abrir
                        </Link>
                        {botaoExcluir(evento)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      <Modal titulo="Editar evento" aberto={editando !== null} aoFechar={() => setEditando(null)}>
        {editando && (
          <form onSubmit={salvarEdicao} className="space-y-4">
            <div>
              <label className="rotulo" htmlFor="editar-nome">
                Nome do evento
              </label>
              <input
                id="editar-nome"
                className="campo"
                autoFocus
                required
                maxLength={200}
                value={editando.nome}
                onChange={(e) => setEditando({ ...editando, nome: e.target.value })}
              />
            </div>
            <div>
              <label className="rotulo" htmlFor="editar-empresa">
                Nome da empresa
              </label>
              <input
                id="editar-empresa"
                className="campo"
                value={editando.empresa}
                onChange={(e) => setEditando({ ...editando, empresa: e.target.value })}
              />
            </div>
            {pode('gerenciar_eventos') && (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-marca-600"
                  checked={editando.teste}
                  onChange={(e) => setEditando({ ...editando, teste: e.target.checked })}
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Evento de teste</span>
                  <span className="block text-xs text-slate-500">
                    Some do portal do colaborador (aba, prêmios e notificações), não manda aviso para o celular e sai
                    da lista de cadastro pelo QR Code. Nada é apagado; desmarque para voltar.
                  </span>
                </span>
              </label>
            )}
            <p className="text-xs text-slate-500">Cores, logo, telão e cadastro ficam em Configuração, dentro do evento.</p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-neutro" onClick={() => setEditando(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn-primario" disabled={salvando || !editando.nome.trim()}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal titulo="Criar ambiente de teste" aberto={copiando !== null} aoFechar={() => setCopiando(null)}>
        {copiando && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Cria o evento <strong>TESTE — {copiando.nome}</strong> para ensaiar os sorteios. O evento real não é
              alterado.
            </p>
            <ul className="space-y-2 text-sm text-slate-700">
              <li className="flex gap-2">
                <Icone nome="check" className="mt-0.5 h-4 w-4 shrink-0 text-marca-600" />
                Configuração, cores, tema do telão, regras e modo do sorteio
              </li>
              <li className="flex gap-2">
                <Icone nome="check" className="mt-0.5 h-4 w-4 shrink-0 text-marca-600" />
                Prêmios (imagens e quantidades) e blocos com a mesma distribuição, tudo zerado
              </li>
              <li className="flex gap-2">
                <Icone nome="check" className="mt-0.5 h-4 w-4 shrink-0 text-marca-600" />
                Participantes com o mesmo RE e setor, com o nome trocado por &quot;Participante 001…&quot; e presença já
                confirmada
              </li>
              <li className="flex gap-2 text-slate-500">
                <Icone nome="fechar" className="mt-0.5 h-4 w-4 shrink-0" />
                Não copia sorteios, entregas, contas, CPF/nascimento, pulseiras nem fotos dos colaboradores
              </li>
            </ul>
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              O evento de teste não aparece no portal do colaborador e não manda avisos para o celular. Lá dentro, use
              &quot;Recomeçar teste&quot; para zerar e ensaiar de novo; quando não precisar mais, exclua-o aqui.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-neutro" onClick={() => setCopiando(null)}>
                Cancelar
              </button>
              <button type="button" className="btn-primario" disabled={salvando} onClick={() => void criarAmbienteTeste()}>
                {salvando ? 'Criando...' : 'Criar ambiente de teste'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal titulo="Excluir evento" aberto={excluindo !== null} aoFechar={() => setExcluindo(null)}>
        {excluindo && (
          <form onSubmit={excluir} className="space-y-4">
            <Aviso tipo="atencao">
              Isto <strong>apaga de vez</strong> o evento <strong>{excluindo.nome}</strong> e tudo dele: participantes,
              prêmios, blocos, presença e configurações. Não dá para desfazer.{' '}
              {excluindo.evento_teste
                ? 'Por ser evento de teste, pode ser apagado mesmo com sorteios.'
                : 'Evento com sorteio só pode ser apagado se estiver marcado como "Evento de teste" (em Editar).'}
            </Aviso>
            {excluindo.evento_teste && (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-rose-600"
                  checked={apagarSorteios}
                  onChange={(e) => setApagarSorteios(e.target.checked)}
                />
                <span className="text-sm text-rose-900">
                  <span className="block font-semibold">Apagar também os sorteios deste evento de teste</span>
                  <span className="block text-xs">
                    Somem os resultados, as entregas e as notificações dele (inclusive do portal dos colaboradores). O
                    registro de auditoria é mantido.
                  </span>
                </span>
              </label>
            )}
            <div>
              <label className="rotulo" htmlFor="confirmar-nome">
                Para confirmar, digite o nome do evento
              </label>
              <input
                id="confirmar-nome"
                className="campo"
                autoFocus
                autoComplete="off"
                value={confirmacao}
                onChange={(e) => setConfirmacao(e.target.value)}
                placeholder={excluindo.nome}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-neutro" onClick={() => setExcluindo(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-perigo"
                disabled={salvando || confirmacao.trim().toLowerCase() !== excluindo.nome.trim().toLowerCase()}
              >
                {salvando ? 'Excluindo...' : 'Excluir evento'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal titulo="Novo evento" aberto={criando} aoFechar={() => setCriando(false)}>
        <form onSubmit={criar} className="space-y-4">
          <div>
            <label className="rotulo" htmlFor="novo-nome">
              Nome do evento
            </label>
            <input
              id="novo-nome"
              className="campo"
              autoFocus
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Confraternização de Fim de Ano 2026"
            />
          </div>
          <div>
            <label className="rotulo" htmlFor="nova-empresa">
              Nome da empresa
            </label>
            <input
              id="nova-empresa"
              className="campo"
              value={empresa}
              onChange={(e) => setEmpresa(e.target.value)}
            />
          </div>
          {(eventos?.length ?? 0) > 0 && (
            <div>
              <label className="rotulo" htmlFor="copiar-de">
                Copiar participantes e configuração de (opcional)
              </label>
              <select id="copiar-de" className="campo" value={copiarDe} onChange={(e) => setCopiarDe(e.target.value)}>
                <option value="">Não copiar: evento em branco</option>
                {(eventos ?? [])
                  .filter((ev) => !ev.demo)
                  .map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.nome}
                      {ev.evento_teste ? ' (teste)' : ''}
                    </option>
                  ))}
              </select>
              {copiarDe && (
                <p className="mt-1 text-xs text-slate-500">
                  Vão junto: participantes (nome, matrícula, setor, foto, CPF e nascimento protegidos, mês de
                  aniversário e quem está fora do sorteio) e a configuração (telão, cores, som, textos e regras).
                  Começam do zero: prêmios, sorteios, presença, pulseiras e o cadastro pelo celular.
                </p>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-neutro" onClick={() => setCriando(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primario" disabled={salvando}>
              {salvando ? 'Criando...' : 'Criar evento'}
            </button>
          </div>
        </form>
      </Modal>
    </Casca>
  )
}
