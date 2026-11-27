-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'UNKNOWN');

-- CreateTable
CREATE TABLE "fuel_availabilities" (
    "id" TEXT NOT NULL,
    "fuelType" "FuelType" NOT NULL,
    "status" "AvailabilityStatus" NOT NULL DEFAULT 'UNKNOWN',
    "source" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fuel_availabilities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fuel_availabilities_stationId_fuelType_observedAt_idx" ON "fuel_availabilities"("stationId", "fuelType", "observedAt");

-- CreateIndex
CREATE INDEX "fuel_availabilities_observedAt_idx" ON "fuel_availabilities"("observedAt");

-- AddForeignKey
ALTER TABLE "fuel_availabilities" ADD CONSTRAINT "fuel_availabilities_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
