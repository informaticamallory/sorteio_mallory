"""Presenca em massa da lista filtrada e evento novo copiando um sorteio anterior."""

from __future__ import annotations

from sqlalchemy import select

from app.database import session_scope
from app.models import AuditLog, Event, Participant, Prize
from apoio import cabecalho, conta
from conftest import montar_evento


def _massa(cliente, cab, event_id, **corpo):
    return cliente.post(f"/api/events/{event_id}/credenciamento/presenca-em-massa", json=corpo, headers=cab)


def test_presenca_de_todos_da_lista_filtrada(cliente, auth):
    event_id, participantes, _ = montar_evento(participantes=5)
    with session_scope() as db:
        for pid in participantes:
            db.get(Participant, pid).presente = False
        for pid in participantes[:3]:
            db.get(Participant, pid).mes_nascimento = 11
        db.get(Participant, participantes[0]).presente = True  # ja estava presente

    # Recepcao confirma um por um, mas nao em massa.
    recepcao = cabecalho(conta("RECEPCAO", login="recepcao-massa"))
    assert _massa(cliente, recepcao, event_id, presente=True, mes=11).status_code == 403

    rh = cabecalho(conta("ORGANIZADOR", login="rh-massa"))
    # So contar nao altera nada; conta so quem muda (2 dos 3 de novembro).
    contagem = _massa(cliente, rh, event_id, presente=True, mes=11, apenas_contar=True)
    assert contagem.status_code == 200 and contagem.json() == {"alterados": 2}
    with session_scope() as db:
        assert db.get(Participant, participantes[1]).presente is False

    assert _massa(cliente, rh, event_id, presente=True, mes=11).json() == {"alterados": 2}
    with session_scope() as db:
        presentes = {pid for pid in participantes if db.get(Participant, pid).presente}
        registro = db.scalar(select(AuditLog).where(AuditLog.acao == "presenca_em_massa"))
        assert registro.detalhes["quantidade"] == 2 and registro.detalhes["filtros"]["mes"] == 11
    assert presentes == set(participantes[:3])  # os de outros meses nao mudaram

    # Desfazer de todos sem filtro: so quem estava presente.
    assert _massa(cliente, rh, event_id, presente=False).json() == {"alterados": 3}
    assert _massa(cliente, rh, event_id, presente=True, mes=13).status_code == 422


def test_evento_novo_copia_participantes_e_configuracao(cliente, auth):
    origem_id, participantes, _ = montar_evento(participantes=3, quantidade_premio=2)
    with session_scope() as db:
        origem = db.get(Event, origem_id)
        origem.tema_telao = "mallory_claro"
        origem.som_sorteio = "caca_niquel"
        origem.telao_subtitulo = "Sorteio de 52 anos"
        origem.autocadastro_ativo = True
        primeiro = db.get(Participant, participantes[0])
        primeiro.identificacao_hash = "a" * 64
        primeiro.cpf_hash = "b" * 64
        primeiro.mes_nascimento = 3
        primeiro.pulseira = "P-9"
        primeiro.presente = True
        segundo = db.get(Participant, participantes[1])
        segundo.participando = False
        segundo.motivo_participacao = "Diretoria"

    rh = cabecalho(conta("ORGANIZADOR", login="rh-copia"))
    resposta = cliente.post("/api/events", json={"nome": "Confraternização 2027", "copiar_de": origem_id}, headers=rh)
    assert resposta.status_code == 201, resposta.text
    novo = resposta.json()
    assert novo["tema_telao"] == "mallory_claro" and novo["som_sorteio"] == "caca_niquel"
    assert novo["telao_subtitulo"] == "Sorteio de 52 anos"
    assert novo["autocadastro_ativo"] is False and novo["evento_teste"] is False

    with session_scope() as db:
        copiados = db.scalars(
            select(Participant).where(Participant.event_id == novo["id"]).order_by(Participant.id)
        ).all()
        assert [p.matricula for p in copiados] == ["00001", "00002", "00003"]
        p1, p2 = copiados[0], copiados[1]
        assert p1.nome == "Participante 1" and p1.identificacao_hash == "a" * 64 and p1.mes_nascimento == 3
        # Comecam do zero: presenca, pulseira e conta; numero da sorte novo.
        assert p1.presente is False and p1.pulseira is None and p1.usuario_id is None and p1.numero_sorteio
        assert p2.participando is False and p2.motivo_participacao == "Diretoria"
        assert db.scalar(select(Prize.id).where(Prize.event_id == novo["id"])) is None
        registro = db.scalar(select(AuditLog).where(AuditLog.event_id == novo["id"], AuditLog.acao == "evento_criado"))
        assert registro.detalhes["copiado_de"] == origem_id and registro.detalhes["participantes"] == 3
        # O evento de origem nao muda.
        assert db.get(Participant, participantes[0]).pulseira == "P-9"

    # Origem inexistente ou de teste (para quem nao e admin): 404.
    assert cliente.post("/api/events", json={"nome": "X", "copiar_de": 999999}, headers=rh).status_code == 404
    with session_scope() as db:
        db.get(Event, origem_id).evento_teste = True
    assert cliente.post("/api/events", json={"nome": "Y", "copiar_de": origem_id}, headers=rh).status_code == 404
    assert cliente.post("/api/events", json={"nome": "Z", "copiar_de": origem_id}, headers=auth).status_code == 201
