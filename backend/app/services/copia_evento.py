"""Evento novo a partir de um sorteio anterior (participantes + configuracao).

Diferente do ambiente de teste, a copia e um evento REAL e leva os dados reais
da base de participantes:
  * copia: nome, matricula, setor, codigos protegidos de CPF/nascimento (para o
    cadastro pelo QR Code), mes de aniversario, foto e participacao (quem
    estava fora do sorteio continua fora, com o motivo);
  * copia a configuracao: visual e cores do telao, som, textos, regras e modo
    do sorteio (as regras precisam ser conferidas de novo);
  * NAO copia: premios, blocos, sorteios, entregas, notificacoes, presenca,
    pulseiras e o vinculo com a conta do portal (no cadastro pelo QR Code a
    pessoa reaproveita a conta que ja tem, pela matricula);
  * a Recepcao sem login e o cadastro pelo QR Code nascem fechados.

O numero da sorte de cada participante e sorteado de novo no evento novo.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Event, Participant
from .ambiente_teste import CAMPOS_COPIADOS

# Configuracao copiada: a do ambiente de teste, menos a empresa (vem do
# formulario) e a confirmacao das regras (o evento novo confere de novo).
CAMPOS = tuple(c for c in CAMPOS_COPIADOS if c not in {"empresa_nome", "regras_confirmadas_em"})


def copiar(db: Session, origem: Event, destino: Event) -> dict:
    """Copia participantes e configuracao de `origem` para `destino`. Nao faz commit."""
    for campo in CAMPOS:
        setattr(destino, campo, getattr(origem, campo))
    if not destino.empresa_nome:
        destino.empresa_nome = origem.empresa_nome
    destino.autocadastro_ativo = False
    destino.recepcao_publica_ativa = False

    participantes = db.scalars(
        select(Participant).where(Participant.event_id == origem.id).order_by(Participant.id)
    ).all()
    for p in participantes:
        db.add(
            Participant(
                event_id=destino.id,
                nome=p.nome,
                matricula=p.matricula,
                setor=p.setor,
                identificacao_hash=p.identificacao_hash,
                cpf_hash=p.cpf_hash,
                mes_nascimento=p.mes_nascimento,
                foto_url=p.foto_url,
                participando=p.participando,
                motivo_participacao=p.motivo_participacao,
                presente=False,
            )
        )
    db.flush()
    return {"copiado_de": origem.id, "copiado_de_nome": origem.nome, "participantes": len(participantes)}
