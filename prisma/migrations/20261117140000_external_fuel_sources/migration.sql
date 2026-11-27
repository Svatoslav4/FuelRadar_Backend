-- CreateEnum
CREATE TYPE "SyncRunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'FAILED');

-- AlterEnum
ALTER TYPE "FuelType" ADD VALUE 'GASOLINE_100';

-- AlterTable
ALTER TABLE "stations" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "externalSource" TEXT;

-- CreateTable
CREATE TABLE "fuel_sync_runs" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" "SyncRunStatus" NOT NULL DEFAULT 'RUNNING',
    "stationsSeen" INTEGER NOT NULL DEFAULT 0,
    "stationsCreated" INTEGER NOT NULL DEFAULT 0,
    "stationsUpdated" INTEGER NOT NULL DEFAULT 0,
    "stationsDeactivated" INTEGER NOT NULL DEFAULT 0,
    "pricesCreated" INTEGER NOT NULL DEFAULT 0,
    "availabilityCreated" INTEGER NOT NULL DEFAULT 0,
    "detailErrors" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "fuel_sync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fuel_sync_runs_source_startedAt_idx" ON "fuel_sync_runs"("source", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "stations_externalSource_externalId_key" ON "stations"("externalSource", "externalId");

