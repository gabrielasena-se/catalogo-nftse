# Roteiro: ligar o pagamento de verdade (Mercado Pago)

Hoje o site está no **modo teste**: o Pix e o cartão são de mentira, aprovados sozinhos, e o botão
de pagar só aparece para quem é Administrador ou Testador.

Quando ligar o modo de verdade, o botão de pagar aparece para **todo mundo que entrou com o Discord**,
na hora. Por isso, siga na ordem e faça tudo de uma vez só.

> **Nunca** cole o Access Token no chat, no Discord ou em qualquer arquivo. Ele vai **só** na Vercel.

---

## Antes de começar

- [ ] O teste do aviso automático deu certo: apareceu a linha com status **200** na tela
      **Webhooks** do Mercado Pago, do lado **Teste**.
- [ ] Você está pronta para atender as compras: quem pagar recebe um ticket no Discord e espera o
      item chegar na carteira. Até o robô comprador ficar pronto, quem compra e envia é você ou a equipe.
- [ ] Os preços do site estão atualizando: o robô dos preços está rodando no GitHub.

## Passo 1 — Aviso automático no lado Produção (Mercado Pago)

1. Entre em **mercadopago.com.br/developers/panel/app** e abra a aplicação **Site NFT-SE**.
2. Vá em **Webhooks → Configuração de webhooks**.
3. Em cima, troque de **Teste** para **Produção**.
4. Cole o mesmo endereço do lado Teste:
   `https://nft-se.com/api/sacola?webhook=mp`
5. Marque o mesmo evento: **Order (Mercado Pago)**.
6. Salve.

## Passo 2 — Pegar o Access Token de produção (Mercado Pago)

1. Na mesma aplicação, vá em **Credenciais de produção**.
2. Copie o **Access Token**, o que começa com `APP_USR-`.
3. Não mande para ninguém: ele vai direto para o próximo passo.

## Passo 3 — Trocar na Vercel

1. Entre em **vercel.com**, abra o projeto do site e vá em **Settings → Environment Variables**.
2. Ache a variável **MP_ACCESS_TOKEN**. Clique nos **⋯ → Edit**, apague o valor antigo (o de teste),
   cole o de produção e salve.
3. Clique em **Add New** e crie a variável:
   - Key: `MP_PRODUCAO`
   - Value: `1`
4. Vá em **Deployments**. No deploy mais recente, clique em **⋯ → Redeploy**.
   As variáveis novas só valem depois disso.

## Passo 4 — Conferir com uma compra de verdade, pequena

1. Ponha na sacola o item mais barato que tiver e pague com o **seu** Pix, de verdade.
2. Confira:
   - [ ] a faixa amarela "MODO TESTE" **não** aparece mais;
   - [ ] o Pix foi debitado da sua conta e apareceu "Pagamento confirmado";
   - [ ] chegou o aviso "Pix pago" no Discord e o ticket foi aberto;
   - [ ] a venda apareceu em **Finanças**, sem o 🧪;
   - [ ] na tela **Webhooks** do Mercado Pago, lado **Produção**, apareceu a linha com status **200**.
3. Se algo der errado, para voltar ao modo teste é só apagar a variável **MP_PRODUCAO** na Vercel e fazer
   **Redeploy**. O token de teste continua guardado na aba Credenciais de teste do Mercado Pago.

## Passo 5 — Limpeza (pode ser no mesmo dia)

- [ ] Apagar em **Finanças** as vendas marcadas com 🧪 TESTE.
- [ ] Tirar o bônus de teste dos seus Cubos.
- [ ] Destrancar o site (sair do modo manutenção), quando quiser abrir para todo mundo.

---

### Se alguém disser que pagou e o pedido não entrou

O site confere sozinho de três jeitos:

1. pela janela de pagamento aberta;
2. pelo aviso automático do Mercado Pago;
3. pelo robô dos preços, que a cada 15 minutos reconsulta os pagamentos que ficaram esperando.

Se mesmo assim não entrar, procure o pagamento no painel do Mercado Pago (**Atividade**) e chame o Claude.
