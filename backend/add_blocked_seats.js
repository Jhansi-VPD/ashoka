const { PrismaClient } = require('./node_modules/@prisma/client');
const prisma = new PrismaClient();

async function addBlockedSeatsColumn() {
  try {
    // Check existing rooms
    const rooms = await prisma.examRoom.findMany({ select: { id: true, blockedSeats: true } });
    console.log('Existing rooms count:', rooms.length);
    console.log('Existing rooms with blockedSeats:', rooms.map(r => ({ id: r.id, blockedSeats: r.blockedSeats })));
    
    // Add the column using raw SQL
    await prisma.$executeRaw`ALTER TABLE "ExamRoom" ADD COLUMN IF NOT EXISTS "blockedSeats" TEXT[] NOT NULL DEFAULT '{}'`;
    console.log('Column added successfully');
    
    // Verify by finding a room and checking its blockedSeats
    const updatedRooms = await prisma.examRoom.findMany({ select: { id: true, blockedSeats: true } });
    console.log('Updated rooms count:', updatedRooms.length);
    console.log('Sample room blockedSeats:', updatedRooms[0]?.blockedSeats);
  } catch (error) {
    console.error('Error adding column:', error);
  } finally {
    await prisma.$disconnect();
  }
}

addBlockedSeatsColumn();