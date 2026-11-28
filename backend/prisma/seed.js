const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  await prisma.ticketTier.createMany({
    data: [
      {
        name: 'Estudante',
        description: 'Acesso completo a todas as palestras e workshops (necessário comprovativo).',
        priceCents: 15000,
        totalQuantity: 100,
        availableQuantity: 100,
      },
      {
        name: 'Profissional',
        description: 'Acesso completo ao evento, certificados digitais e kit de boas-vindas.',
        priceCents: 30000,
        totalQuantity: 150,
        availableQuantity: 150,
      },
      {
        name: 'VIP',
        description: 'Acesso prioritário, área VIP com networking e jantar com os palestrantes.',
        priceCents: 60000,
        totalQuantity: 30,
        availableQuantity: 30,
      },
    ],
  });
  console.log('Lotes de ingressos inseridos com sucesso!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });