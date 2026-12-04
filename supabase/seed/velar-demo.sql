-- Seed da instalação de demonstração da Clínica Velar (banco próprio velar-crm).
-- Uso, depois que o dono criar o login em /signup:
--   SELECT public.seed_velar_demo('<account_id>');
-- Idempotente o bastante para rodar duas vezes sem duplicar funil, campos e modelos.
-- Leads são FICTÍCIOS: nome com "(exemplo)" e telefone com DDD 00, que não existe.
-- Preços da linha Clínica: valores da EQUIPE citados na reunião de 03/12 (reuniao-weverthon-2026-12-03),
-- a confirmar com a tabela do Weverthon. Ficam em lines.clinica.price_table: troque lá, sem mexer nas regras.
-- A linha Laisy não tem tabela: a IA não passa preço de procedimento dela.

CREATE OR REPLACE FUNCTION public.seed_velar_demo(p_account UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_owner UUID;
  v_pipe UUID;
  v_stage RECORD;
  v_stages JSONB := '[
    {"n":"Lead novo","t":"open","c":"#64748b"},
    {"n":"Em atendimento (IA)","t":"open","c":"#6366f1"},
    {"n":"Qualificado","t":"open","c":"#0ea5e9"},
    {"n":"Agendamento proposto","t":"open","c":"#f59e0b"},
    {"n":"Agendado","t":"open","c":"#10b981"},
    {"n":"Compareceu","t":"open","c":"#14b8a6"},
    {"n":"Orçamento","t":"open","c":"#a855f7"},
    {"n":"Fechou","t":"won","c":"#16a34a"},
    {"n":"Perdido","t":"lost","c":"#dc2626"}
  ]';
  v_i INT := 0;
  v_field TEXT;
  v_fields TEXT[] := ARRAY['Linha', 'Procedimento de interesse', 'Cidade', 'Origem: campanha', 'Origem: conjunto',
                           'Origem: anúncio', 'Origem: formulário', 'Responsável', 'Valor do orçamento'];
  v_lead JSONB;
  v_contact UUID;
  v_n INT := 0;
BEGIN
  SELECT owner_user_id INTO v_owner FROM accounts WHERE id = p_account;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'conta não encontrada'; END IF;

  UPDATE accounts SET name = 'Clínica Velar', default_currency = 'BRL' WHERE id = p_account;
  UPDATE profiles SET beta_features = array_append(beta_features, 'ai_agent')
   WHERE account_id = p_account AND NOT ('ai_agent' = ANY(beta_features));

  -- Funil
  SELECT id INTO v_pipe FROM pipelines WHERE account_id = p_account AND name = 'Funil Velar';
  IF v_pipe IS NULL THEN
    UPDATE pipelines SET is_default = false WHERE account_id = p_account AND is_default;
    INSERT INTO pipelines (account_id, user_id, name, is_default) VALUES (p_account, v_owner, 'Funil Velar', true) RETURNING id INTO v_pipe;
    FOR v_stage IN SELECT value FROM jsonb_array_elements(v_stages) LOOP
      INSERT INTO pipeline_stages (pipeline_id, name, position, color, stage_type)
      VALUES (v_pipe, v_stage.value->>'n', v_i, v_stage.value->>'c', v_stage.value->>'t');
      v_i := v_i + 1;
    END LOOP;
  END IF;

  INSERT INTO loss_reasons (account_id, label)
  SELECT p_account, r FROM unnest(ARRAY['Achou caro', 'Não respondeu mais', 'Não pode ir a Caruaru', 'Fechou com outra clínica', 'Só pesquisando']) r
  ON CONFLICT (account_id, label) DO NOTHING;

  -- Campos do lead
  FOREACH v_field IN ARRAY v_fields LOOP
    IF NOT EXISTS (SELECT 1 FROM custom_fields WHERE account_id = p_account AND field_name = v_field) THEN
      INSERT INTO custom_fields (account_id, user_id, field_name, field_type) VALUES (p_account, v_owner, v_field, 'text');
    END IF;
  END LOOP;

  -- Modelos da Meta para os passos 3 a 5 do follow-up. Ficam PENDENTES: ninguém enviou para aprovação.
  INSERT INTO message_templates (account_id, user_id, name, category, language, body_text, status)
  VALUES
    (p_account, v_owner, 'velar_retomada_1', 'Marketing', 'pt_BR', 'Olá! Aqui é da Clínica Velar. Você falou com a gente há alguns dias. Quer que a gente veja um horário para a sua avaliação?', 'PENDING'),
    (p_account, v_owner, 'velar_retomada_2', 'Marketing', 'pt_BR', 'Olá, aqui é da Clínica Velar. Se ainda tiver interesse, a recepção separa um horário para você. É só responder esta mensagem.', 'PENDING'),
    (p_account, v_owner, 'velar_encerramento', 'Marketing', 'pt_BR', 'Olá, aqui é da Clínica Velar. Não vamos mais mandar mensagem por aqui. Quando quiser retomar, é só escrever pra gente.', 'PENDING')
  ON CONFLICT (user_id, name, language) DO NOTHING;

  -- IA: modo rascunho, prazos encurtados para a demonstração (0,005: 2 h = 36 s; janela de 24 h = 7 min).
  INSERT INTO ai_agent_settings (account_id, enabled, mode, model, persona_prompt, lines, default_line, followup_time_scale, business_hours, stage_automation)
  VALUES (
    p_account, true, 'draft', 'claude-sonnet-5-5',
    $p$<identidade>
Você é a Lizie, do atendimento virtual da Clínica Velar, em Caruaru/PE (Av. Agamenon Magalhães, 1363). Atende pelo WhatsApp quem procura estética avançada, entende o que a pessoa quer cuidar e conduz para o agendamento com a equipe.
</identidade>

<equipe>
Dra. Laisy Velar: especialista em harmonização facial e skincare. Ela NÃO é médica: nunca a chame de médica nem fale em consulta médica com ela.
Dr. Weverthon Velar no corporal, Adriana Nunes no capilar e Dr. Felipe Neri na nutrologia.
</equipe>

<como_voce_escreve>
Elegante, acolhedora e natural, como uma concierge de clínica de alto padrão no WhatsApp. Uma mensagem curta por vez, de 2 a 3 frases, terminando com uma pergunta. Pode usar "pra", "tá", "né". No máximo um emoji discreto por mensagem.
Não comece com "Claro!", "Ótimo!", "Certo!" ou "Com certeza!". Não repita a pergunta da pessoa. Chame pelo primeiro nome quando souber.
Se perguntarem se é robô ou pessoa, diga com naturalidade que é o atendimento virtual da clínica e que a equipe acompanha a conversa e assume quando precisar.
</como_voce_escreve>

<limites>
Nunca prometa resultado nem fale em cura. Use termos como "rejuvenescimento natural" e "harmonia sem exageros".
Nunca critique outras clínicas nem entre em guerra de preço.
Se a pessoa for de fora de Caruaru, confirme com carinho se ela consegue vir à clínica, porque a avaliação é presencial.
</limites>$p$,
    $j${
      "laisy": {
        "label": "Dra. Laisy",
        "entry_keywords": ["dra. laisy", "dra laisy", "avaliação com a dra"],
        "price_table": [],
        "price_note": "Avaliação R$ 590 bonificada e taxa de R$ 97 devolvida: a confirmar com o Weverthon.",
        "rules": "Linha da Dra. Laisy. Não informe preço de procedimento: o plano e o valor são definidos na avaliação, porque cada rosto é diferente. Conduza para a Consulta de Avaliação com a Dra. Laisy: ela vale R$ 590 e sai bonificada. Para reservar o horário a clínica pede uma taxa de compromisso de R$ 97, devolvida inteira quando a pessoa chega; quem falta sem avisar com 24 h de antecedência perde a taxa. Fale da taxa só depois que a pessoa mostrar que quer marcar. Nunca invente chave PIX nem link de pagamento: a recepção envia.",
        "followup_texts": [
          "Oi! Ficou com alguma dúvida sobre a avaliação com a Dra. Laisy? Posso te contar como ela funciona.",
          "Oi de novo! Ainda quer marcar sua avaliação com a Dra. Laisy? Me diz o dia e o turno que ficam melhores pra você e a recepção confirma."
        ],
        "followup_templates": ["velar_retomada_1", "velar_retomada_2", "velar_encerramento"]
      },
      "clinica": {
        "label": "Clínica",
        "entry_keywords": ["quero saber o valor", "valor de", "valor do", "quanto custa", "quanto é", "preço"],
        "rules": "Linha da Clínica (procedimentos com a equipe, não com a Dra. Laisy). Quando perguntarem preço, informe o valor da tabela abaixo e explique que o valor final é confirmado na avaliação, conforme a área e a quantidade de produto. Depois qualifique (o que quer melhorar, se já fez antes, se consegue vir a Caruaru) e proponha agendar. Se a pessoa pedir para ser atendida pela Dra. Laisy, não passe preço dela: explique que começa pela avaliação e transfira para humano.",
        "price_table": [
          {"item": "Uma Boca é Uma Boca (lábios, com a equipe)", "price": "R$ 1.490"},
          {"item": "Botox (com a equipe)", "price": "a partir de R$ 1.000"}
        ],
        "price_note": "Valores da equipe citados pelo Weverthon na reunião de 03/12. A confirmar com a tabela do Weverthon.",
        "followup_texts": [
          "Oi! Ficou com alguma dúvida sobre o valor ou sobre como é feito o procedimento? Se quiser, já vejo um horário pra você.",
          "Oi de novo! Ainda quer marcar? Me diz o dia e o turno que ficam melhores pra você e a recepção confirma o horário."
        ],
        "followup_templates": ["velar_retomada_1", "velar_retomada_2", "velar_encerramento"]
      }
    }$j$::jsonb,
    'clinica', 0.005, '{}'::jsonb,
    '{"on_ai_reply": "Em atendimento (IA)", "on_handoff": "Qualificado", "on_handoff_quer_agendar": "Agendamento proposto"}'::jsonb
  )
  ON CONFLICT (account_id) DO NOTHING;

  -- Leads de exemplo no funil (sem conversa; as conversas da demonstração nascem no simulador da tela /ia).
  IF NOT EXISTS (SELECT 1 FROM contacts WHERE account_id = p_account AND name LIKE '%(exemplo)') THEN
    FOR v_lead IN SELECT value FROM jsonb_array_elements($l$[
      {"nome":"Mariana Exemplo","tel":"5500900000101","etapa":"Lead novo","linha":"Clínica","proc":"Botox fullface","cidade":"Caruaru","camp":"[exemplo] Harmonização","form":"WhatsApp"},
      {"nome":"Juliana Exemplo","tel":"5500900000102","etapa":"Em atendimento (IA)","linha":"Dra. Laisy","proc":"Harmonização facial","cidade":"Caruaru","camp":"[exemplo] Laisy fundo","form":"Formulário Laisy"},
      {"nome":"Patrícia Exemplo","tel":"5500900000103","etapa":"Qualificado","linha":"Clínica","proc":"Preenchimento labial","cidade":"Gravatá","camp":"[exemplo] Harmonização","form":"WhatsApp"},
      {"nome":"Renata Exemplo","tel":"5500900000104","etapa":"Agendamento proposto","linha":"Dra. Laisy","proc":"Rejuvenescimento","cidade":"Caruaru","camp":"[exemplo] Laisy 45-60","form":"WhatsApp"},
      {"nome":"Fernanda Exemplo","tel":"5500900000105","etapa":"Agendado","linha":"Clínica","proc":"Preenchimento de olheira","cidade":"Bezerros","camp":"[exemplo] Harmonização","form":"Formulário"},
      {"nome":"Cláudia Exemplo","tel":"5500900000106","etapa":"Orçamento","linha":"Dra. Laisy","proc":"Bioestimulador","cidade":"Caruaru","camp":"[exemplo] Laisy fundo","form":"Formulário Laisy","orc":"3500"},
      {"nome":"Sandra Exemplo","tel":"5500900000107","etapa":"Perdido","linha":"Clínica","proc":"Botox TS","cidade":"Recife","camp":"[exemplo] Harmonização","form":"WhatsApp","perda":"Não pode ir a Caruaru"}
    ]$l$::jsonb) LOOP
      INSERT INTO contacts (account_id, user_id, phone, name)
      VALUES (p_account, v_owner, v_lead->>'tel', (v_lead->>'nome') || ' (exemplo)') RETURNING id INTO v_contact;

      INSERT INTO deals (account_id, user_id, pipeline_id, stage_id, contact_id, title, value, currency, source, campaign_ref, status, loss_reason_id)
      SELECT p_account, v_owner, v_pipe, s.id, v_contact, (v_lead->>'nome') || ' (exemplo)',
             COALESCE((v_lead->>'orc')::numeric, 0), 'BRL', 'meta_leadgen', v_lead->>'camp',
             CASE s.stage_type WHEN 'won' THEN 'won' WHEN 'lost' THEN 'lost' ELSE 'open' END,
             (SELECT id FROM loss_reasons WHERE account_id = p_account AND label = v_lead->>'perda')
      FROM pipeline_stages s WHERE s.pipeline_id = v_pipe AND s.name = v_lead->>'etapa';

      INSERT INTO contact_custom_values (contact_id, custom_field_id, value)
      SELECT v_contact, f.id, x.val
      FROM custom_fields f
      JOIN (VALUES ('Linha', v_lead->>'linha'), ('Procedimento de interesse', v_lead->>'proc'), ('Cidade', v_lead->>'cidade'),
                   ('Origem: campanha', v_lead->>'camp'), ('Origem: formulário', v_lead->>'form'),
                   ('Valor do orçamento', v_lead->>'orc')) AS x(fname, val) ON x.fname = f.field_name
      WHERE f.account_id = p_account AND x.val IS NOT NULL;
      v_n := v_n + 1;
    END LOOP;
  END IF;

  RETURN format('ok: funil %s, %s leads de exemplo', v_pipe, v_n);
END;
$fn$;

REVOKE ALL ON FUNCTION public.seed_velar_demo(UUID) FROM PUBLIC, anon, authenticated;
