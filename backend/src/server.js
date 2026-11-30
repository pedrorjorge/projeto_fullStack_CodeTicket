require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { createPaymentIntent, checkPaymentStatus } = require('./gateways/gatewayService');

const prisma = new PrismaClient();
const app = express();

app.set('trust proxy', 1);

app.use(helmet());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisições originadas deste IP, tente novamente mais tarde.' }
});
app.use('/api/', limiter);

const allowedOrigins = process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',') : ['http://localhost:8080', 'http://localhost:3000', 'http://127.0.0.1:8080'];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(new Error('Bloqueado pela política de CORS'));
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-order-token']
}));

app.post('/api/webhooks/payment', express.raw({ type: 'application/json' }));
app.use(express.json());

function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function isValidCPF(cpf) {
  if (!cpf) return false;
  const cleanCPF = cpf.replace(/\D/g, '');
  if (cleanCPF.length !== 11 || /^(\d)\1+$/.test(cleanCPF)) return false;

  let sum = 0;
  let remainder;
  for (let i = 1; i <= 9; i++) {
    sum += parseInt(cleanCPF.substring(i - 1, i), 10) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(cleanCPF.substring(9, 10), 10)) return false;

  sum = 0;
  for (let i = 1; i <= 10; i++) {
    sum += parseInt(cleanCPF.substring(i - 1, i), 10) * (12 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(cleanCPF.substring(10, 11), 10)) return false;

  return true;
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'CodeTicket API a funcionar com sucesso!' });
});

app.get('/api/tickets', async (req, res) => {
  try {
    const tickets = await prisma.ticketTier.findMany({
      orderBy: { priceCents: 'asc' },
    });
    res.json(tickets);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Erro ao buscar ingressos.' });
  }
});

app.post('/api/orders', async (req, res) => {
  const { customerName, customerEmail, customerDocument, tierId, quantity = 1 } = req.body;

  if (!customerName || customerName.trim().length < 3) {
    return res.status(400).json({ error: 'Nome completo inválido ou muito curto.' });
  }
  if (!customerEmail || !isValidEmail(customerEmail)) {
    return res.status(400).json({ error: 'Endereço de e-mail inválido.' });
  }
  if (!customerDocument || !isValidCPF(customerDocument)) {
    return res.status(400).json({ error: 'CPF inválido. Certifique-se de informar 11 dígitos reais.' });
  }

  const parsedQuantity = parseInt(quantity, 10);
  if (isNaN(parsedQuantity) || parsedQuantity <= 0 || parsedQuantity > 10) {
    return res.status(400).json({ error: 'A quantidade deve ser um número inteiro entre 1 e 10.' });
  }

  let order;
  try {
    const tier = await prisma.ticketTier.findUnique({ where: { id: tierId } });
    if (!tier) {
      return res.status(404).json({ error: 'Lote de ingressos não encontrado.' });
    }

    const totalAmountCents = tier.priceCents * parsedQuantity;

    order = await prisma.$transaction(async (tx) => {
      const updateResult = await tx.ticketTier.updateMany({
        where: { id: tierId, availableQuantity: { gte: parsedQuantity } },
        data: { availableQuantity: { decrement: parsedQuantity } },
      });

      if (updateResult.count === 0) {
        throw new Error('Estoque esgotado ou insuficiente para a quantidade solicitada.');
      }

      return await tx.order.create({
        data: {
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim().toLowerCase(),
          customerDocument: customerDocument.replace(/\D/g, ''),
          totalAmountCents,
          quantity: parsedQuantity,
          status: 'PENDING',
          ticketCode: 'TICKET-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
          accessToken: crypto.randomBytes(16).toString('hex'),
          tierId,
        },
      });
    });

    let gatewayResponse;
    try {
      gatewayResponse = await createPaymentIntent({
        orderId: order.id,
        amount: totalAmountCents,
        customer: { name: customerName, email: customerEmail, document: customerDocument },
      });
    } catch (gatewayError) {
      console.error('Erro na comunicação com o gateway:', gatewayError.message);
      
      await prisma.$transaction(async (tx) => {
        await tx.ticketTier.update({
          where: { id: tierId },
          data: { availableQuantity: { increment: parsedQuantity } }
        });
        await tx.order.update({
          where: { id: order.id },
          data: { status: 'FAILED' }
        });
      });

      return res.status(502).json({ error: 'Falha na comunicação com o gateway de pagamento.' });
    }

    const payment = await prisma.payment.create({
      data: {
        gatewayName: gatewayResponse.gatewayName,
        externalId: gatewayResponse.externalId,
        paymentMethod: gatewayResponse.paymentMethod,
        paymentUrl: gatewayResponse.paymentUrl,
        pixCode: gatewayResponse.pixCode,
        rawResponse: JSON.stringify(gatewayResponse.rawResponse || {}),
        orderId: order.id,
      },
    });

    return res.status(201).json({
      message: 'Pedido criado com sucesso! Aguardando pagamento.',
      order: { ...order, payments: [payment] },
    });
  } catch (error) {
    console.error('Erro ao processar pedido:', error);
    const isProd = process.env.NODE_ENV === 'production';
    return res.status(500).json({ error: isProd ? 'Erro interno ao processar o pedido.' : error.message });
  }
});

app.get('/api/orders/:id', async (req, res) => {
  const { id } = req.params;
  const token = req.query.token || req.headers['x-order-token'];

  try {
    const order = await prisma.order.findUnique({
      where: { id },
      include: { tier: true, payments: true },
    });

    if (!order || order.accessToken !== token) {
      return res.status(403).json({ error: 'Acesso negado ou pedido não encontrado.' });
    }
    return res.json(order);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erro ao buscar pedido.' });
  }
});

function calculateQuantityFromOrder(order) {
  return order.quantity || 1;
}

app.post('/api/orders/:id/sync', async (req, res) => {
  const { id } = req.params;
  const token = req.query.token || req.headers['x-order-token'];

  try {
    const order = await prisma.order.findUnique({
      where: { id },
      include: { payments: true, tier: true },
    });

    if (!order || order.accessToken !== token) {
      return res.status(403).json({ error: 'Acesso não autorizado.' });
    }

    const payment = Array.isArray(order?.payments) ? order.payments[0] : order?.payments;
    if (!payment) {
      return res.status(404).json({ error: 'Pagamento não encontrado.' });
    }

    const externalStatus = await checkPaymentStatus(payment.externalId);
    const newStatus = externalStatus.status.toUpperCase();
    const isNowCancelledOrRejected = (order.status === 'PENDING') && (newStatus === 'REJECTED' || newStatus === 'CANCELLED');

    const updatedOrder = await prisma.$transaction(async (tx) => {
      if (isNowCancelledOrRejected && order.tierId) {
        const qty = calculateQuantityFromOrder(order);
        await tx.ticketTier.update({
          where: { id: order.tierId },
          data: { availableQuantity: { increment: qty } }
        });
      }

      return await tx.order.update({
        where: { id },
        data: { status: newStatus },
      });
    });

    return res.json({ message: 'Status sincronizado com sucesso!', order: updatedOrder });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error.message || 'Erro ao sincronizar status.' });
  }
});

app.post('/api/webhooks/payment', async (req, res) => {
  const signatureHeader = req.headers['x-gateway-signature'] || req.headers['x-signature'] || '';
  const webhookSecret = process.env.GATEWAY_WEBHOOK_SECRET;

  if (webhookSecret) {
    if (!signatureHeader) {
      return res.status(401).json({ error: 'Assinatura do webhook ausente.' });
    }

    const rawBody = req.body;
    const computedSignature = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

    const sigBuffer = Buffer.from(signatureHeader);
    const compBuffer = Buffer.from(computedSignature);

    let isValidSignature = false;
    if (sigBuffer.length === compBuffer.length) {
      isValidSignature = crypto.timingSafeEqual(sigBuffer, compBuffer);
    }

    if (!isValidSignature) {
      return res.status(401).json({ error: 'Assinatura do webhook inválida.' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    return res.status(500).json({ error: 'Webhook secret não configurado no servidor em produção.' });
  }

  let eventData;
  try {
    eventData = JSON.parse(req.body.toString('utf8'));
  } catch (err) {
    return res.status(400).json({ error: 'Payload inválido.' });
  }

  const { externalId, status, transactionId } = eventData;
  const targetExternalId = externalId || transactionId;

  if (!targetExternalId || !status) {
    return res.status(400).json({ error: 'Identificador externo e status obrigatórios.' });
  }

  const validStatuses = ['APPROVED', 'REJECTED', 'CANCELLED', 'PENDING'];
  const normalizedStatus = status.toUpperCase();

  if (!validStatuses.includes(normalizedStatus)) {
    return res.status(400).json({ error: 'Status inválido.' });
  }

  try {
    const payment = await prisma.payment.findFirst({
      where: { externalId: targetExternalId },
      include: { order: { include: { tier: true } } }
    });

    if (!payment || !payment.order) {
      return res.status(404).json({ error: 'Transação ou pedido não encontrado.' });
    }

    if (payment.status === normalizedStatus && payment.order.status === normalizedStatus) {
      return res.json({ received: true, message: 'Notificação duplicada ignorada.' });
    }

    if (payment.order.status === 'APPROVED' && normalizedStatus !== 'APPROVED') {
      return res.status(400).json({ error: 'Não é permitido alterar pedido já aprovado.' });
    }

    const shouldReturnStock = (payment.order.status === 'PENDING') && (normalizedStatus === 'REJECTED' || normalizedStatus === 'CANCELLED');

    await prisma.$transaction(async (tx) => {
      if (shouldReturnStock && payment.order.tierId) {
        const qty = calculateQuantityFromOrder(payment.order);
        await tx.ticketTier.update({
          where: { id: payment.order.tierId },
          data: { availableQuantity: { increment: qty } }
        });
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: normalizedStatus, rawResponse: req.body.toString('utf8') }
      });

      await tx.order.update({
        where: { id: payment.orderId },
        data: { status: normalizedStatus }
      });
    });

    return res.json({ received: true, orderId: payment.orderId, status: normalizedStatus, message: 'Webhook processado com atomicidade e segurança.' });
  } catch (error) {
    console.error('Erro no webhook:', error);
    return res.status(500).json({ error: 'Erro interno ao processar webhook.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor a correr na porta ${PORT}`);
});