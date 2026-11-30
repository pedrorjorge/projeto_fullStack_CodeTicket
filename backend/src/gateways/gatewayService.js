const axios = require('axios');

const GATEWAY_API_URL = process.env.GATEWAY_API_URL || 'https://www.juntosefaz.com.br/gateway/api/v1';
const GATEWAY_TOKEN = process.env.GATEWAY_TOKEN || '';


async function createPaymentIntent({ orderId, amount, customer }) {
  if (!GATEWAY_TOKEN || GATEWAY_TOKEN === 'seu_token_aqui') {
    throw new Error('GATEWAY_TOKEN não configurado corretamente nas variáveis de ambiente.');
  }

  try {
    const response = await axios.post(
      `${GATEWAY_API_URL}/payments`,
      {
        orderId,
        amount,
        customer: {
          name: customer.name,
          email: customer.email,
          document: customer.document,
        },
      },
      {
        headers: {
          'Authorization': `Bearer ${GATEWAY_TOKEN}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000, // Timeout de 10 segundos
      }
    );

    const data = response.data;
    return {
      gatewayName: 'JUNTOS_SE_FAZ',
      externalId: data.externalId || data.id || data.transactionId,
      paymentMethod: data.paymentMethod || 'PIX',
      paymentUrl: data.paymentUrl || data.url || '',
      pixCode: data.pixCode || data.pixCopiaECola || '',
      rawResponse: data,
    };
  } catch (error) {
    console.error('Erro detalhado na criação de pagamento no gateway:', error.response?.data || error.message);
    throw new Error(`Falha na comunicação com o gateway de pagamento: ${error.response?.data?.message || error.message}`);
  }
}

async function checkPaymentStatus(externalId) {
  if (!GATEWAY_TOKEN || GATEWAY_TOKEN === 'seu_token_aqui') {
    throw new Error('GATEWAY_TOKEN não configurado corretamente nas variáveis de ambiente.');
  }

  try {
    const response = await axios.get(
      `${GATEWAY_API_URL}/payments/${externalId}`,
      {
        headers: {
          'Authorization': `Bearer ${GATEWAY_TOKEN}`,
        },
        timeout: 10000,
      }
    );

    const data = response.data;
    const status = (data.status || 'PENDING').toUpperCase();

    return {
      status, // Ex: 'APPROVED', 'PENDING', 'REJECTED', 'CANCELLED'
      externalId,
      rawResponse: data,
    };
  } catch (error) {
    console.error(`Erro ao consultar status do pagamento ${externalId}:`, error.response?.data || error.message);
    throw new Error(`Não foi possível consultar o status do pagamento junto ao gateway. Tente novamente mais tarde.`);
  }
}

module.exports = {
  createPaymentIntent,
  checkPaymentStatus,
};