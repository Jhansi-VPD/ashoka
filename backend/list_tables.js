const { PrismaClient } = require('./node_modules/@prisma/client');
const prisma = new PrismaClient();

async function listTables() {
  try {
    const result = await prisma.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    console.log('Tables:', result);
  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await prisma.$disconnect();
  }
}

listTables();