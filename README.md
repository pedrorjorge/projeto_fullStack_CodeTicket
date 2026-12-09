# 🎟️ CodeTicket

Plataforma full stack de venda de ingressos para eventos, com pagamento via Pix integrado ao gateway Juntos Se Faz.

Projeto desenvolvido para o desafio técnico de Desenvolvedor Full Stack Júnior.

🔗 **Aplicação hospedada:** Execução local via Docker Compose



1. Descrição do projeto

CodeTicket permite que um visitante escolha um lote de ingressos (Estudante, Profissional ou VIP), informe seus dados, gere uma cobrança Pix e acompanhe o status do pagamento em tempo real. Os pedidos e pagamentos ficam registrados em um banco relacional, e o histórico de compras pode ser consultado.



2. Objetivo da aplicação

Simular o fluxo completo de um e-commerce com pagamento online:

Catálogo de ingressos com controle de estoque.
Criação de pedido com validação dos dados do comprador.
Geração de cobrança no gateway de pagamento (sandbox).
Atualização do status por polling, sincronização manual e webhook.
Persistência e consulta de pedidos/pagamentos.



3. Tecnologias utilizadas

Front-end	HTML5, JavaScript (vanilla), Tailwind CSS (via CDN), servido por Nginx
Back-end	Node.js 18, Express 4, Axios
Banco de dados	PostgreSQL 15 + Prisma ORM 5 (migrations versionadas)
Segurança	Helmet, express-rate-limit, CORS com lista de origens, HMAC-SHA256 no webhook
Infraestrutura	Docker e Docker Compose



## 4. Como executar localmente

### Pré-requisitos
- **Docker** e **Docker Compose** *(ou Node.js 18+ e PostgreSQL 15+)*
- Credenciais de sandbox do gateway **Juntos Se Faz**

### Opção A — Docker Compose (recomendada)

```bash
# 1. Clonar o repositório
git clone https://github.com/<seu-usuario>/<seu-repositorio>.git
cd <seu-repositorio>

# 2. Informar suas credenciais de sandbox
# Edite o serviço "backend" em docker-compose.yml (GATEWAY_TOKEN,
# GATEWAY_WEBHOOK_SECRET e HISTORY_SECRET_TOKEN).

# 3. Subir banco, API e front-end
docker compose up --build
```


Opção B — Execução manual

```bash
# 1. Banco de dados (apenas o container do Postgres)
docker compose up -d db

# 2. Back-end
cd backend
npm install
cp .env.example .env          # Preencha as variáveis de ambiente
npx prisma migrate dev        # Aplica as migrations
npm run db:seed               # Cria os lotes de ingressos
npm run dev                   # Inicia a API em http://localhost:3000

# 3. Front-end (em outro terminal, na raiz do projeto)
# O front usa caminhos relativos (/api), então é preciso um proxy para a API:
npx http-server frontend -p 8080 -P http://localhost:3000
```


6. Webhook

POST /api/webhooks/payment recebe notificações de mudança de status:

Valida a assinatura HMAC-SHA256 do corpo bruto (x-gateway-signature ou x-signature) com GATEWAY_WEBHOOK_SECRET, usando timingSafeEqual.
Idempotente: notificações duplicadas são ignoradas.
Um pedido já aprovado não pode ser rebaixado para outro status.
Ao receber REJECTED ou CANCELLED de um pedido pendente, o estoque é devolvido na mesma transação.

```text
Mapeamento de status

   Status	Significado
   PENDING	Aguardando pagamento
   APPROVED	Pagamento confirmado
   REJECTED / CANCELLED	Pagamento recusado ou cancelado (estoque devolvido)
   FAILED	Falha ao comunicar com o gateway na criação do pedido
```


7. Principais funcionalidades

```text
🎫 Catálogo de ingressos com preço e disponibilidade por lote.
🛒 Checkout com formulário validado no front e no back.
📦 Controle de estoque atômico — evita venda acima da quantidade disponível, mesmo com requisições simultâneas.
💸 Pagamento via Pix com código copia e cola e botão de copiar.
🔄 Status em tempo real por polling automático (4 s), com opção de verificação manual.
🪝 Webhook com assinatura criptográfica e idempotência.
🔍 Histórico de pedidos por e-mail ou CPF, protegido por token.
🔔 Feedback visual com notificações (toasts) de sucesso e erro.
📱 Interface responsiva (mobile e desktop).
🐳 Docker Compose com banco, API e front-end.
```

## 8. Estrutura do projeto

```text
├── docker-compose.yml
├── README.md
├── backend/
│   ├── Dockerfile
│   ├── .env.example
│   ├── package.json
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── seed.js
│   │   └── migrations/
│   └── src/
│       ├── server.js                  # Rotas, validações e regras de negócio
│       └── gateways/
│           └── gatewayService.js      # Integração com o gateway
└── frontend/
    ├── Dockerfile
    ├── nginx.conf                     # Configuração do servidor web
    └── index.html
```


9. Utilização de Inteligência Artificial

Ferramentas utilizadas: [Claude, Google Gemini e Chat GPT]

Etapas em que foram utilizadas: definição da ideia e da arquitetura, modelagem do Prisma, validações, revisão de segurança, Docker, documentação

Finalidade: acelerar a escrita de código repetitivo, revisar boas práticas de segurança, sugerir correções de bugs e organizar a documentação

Como o código foi revisado, validado e testado:

Leitura e entendimento linha a linha do código gerado.
Testes manuais de cada rota (criação de pedido, consulta, sincronização, histórico e webhook).
Testes dos cenários de erro: CPF/e-mail inválidos, estoque insuficiente, gateway indisponível e assinatura de webhook inválida.
Validação da integração com o gateway no ambiente de sandbox.
Ajustes manuais para aderir às regras de negócio e à documentação oficial do gateway.
