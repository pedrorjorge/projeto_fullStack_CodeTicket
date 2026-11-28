const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const app = express();

app.use(express.json());
app.use(cors());

// Rota de teste da API
app.get('/api/health', (req, res) => {
  res.json({ status: 'CodeTicket API a funcionar com sucesso!' });
});

// Rota para listar os ingressos disponíveis
app.get('/api/tickets', async (req, res) => {
  try {
    const tickets = await prisma.ticketTier.findMany({
      orderBy: { priceCents: 'asc' },
    });
    res.json(tickets);
  } catch (error) {
    res.status(500).json({ error: 'Erro ao buscar ingressos.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor a correr na porta ${PORT}`);
});