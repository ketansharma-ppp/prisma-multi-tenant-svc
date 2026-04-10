-- CreateEnum
CREATE TYPE "PG_EntityType" AS ENUM ('USER', 'BUSINESS');

-- CreateEnum
CREATE TYPE "PG_BillStatus" AS ENUM ('DRAFT', 'VOID', 'APPROVED', 'DELETED');

-- CreateEnum
CREATE TYPE "PG_ParentAccountType" AS ENUM ('TO_BE_FIXED', 'BANK', 'ACCOUNTS_RECEIVABLE', 'OTHER_CURRENT_ASSETS', 'OTHER_ASSETS', 'FIXED_ASSETS', 'CREDIT_CARD', 'ACCOUNTS_PAYABLE', 'OTHER_CURRENT_LIABILITIES', 'LONG_TERM_LIABILITIES', 'EQUITY', 'COST_OF_GOODS_SOLD', 'EXPENSES', 'OTHER_EXPENSES', 'INCOME', 'OTHER_INCOME');

-- CreateEnum
CREATE TYPE "PG_EntrySource" AS ENUM ('QBO', 'XERO', 'FRESHBOOKS', 'ZOHOBOOKS', 'SAGE_INTACCT', 'SHOPIFY', 'EMAIL', 'MANUAL');

-- CreateEnum
CREATE TYPE "PG_SyncStatus" AS ENUM ('PENDING', 'PROCESSING', 'SYNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "PG_InvoiceStatus" AS ENUM ('DRAFT', 'VOID', 'APPROVED', 'DELETED');

-- CreateEnum
CREATE TYPE "PG_ItemType" AS ENUM ('UNKNOWN', 'INVENTORY', 'SERVICE', 'NON_INVENTORY');

-- CreateEnum
CREATE TYPE "PG_DraftStatus" AS ENUM ('DRAFT', 'CREATED');

-- CreateEnum
CREATE TYPE "PG_DraftType" AS ENUM ('OCR', 'MANUAL');

-- CreateEnum
CREATE TYPE "PG_PaymentRequestStatus" AS ENUM ('IN_QUEUE', 'PENDING', 'APPROVED', 'PROCESSING', 'FAILED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'EXPIRED', 'PARTIAL_PAID', 'REVERSED', 'DELETED', 'REJECTED', 'SCHEDULED');

-- CreateEnum
CREATE TYPE "PG_ContactDocumentEntityType" AS ENUM ('CUSTOMER', 'VENDOR');

-- CreateEnum
CREATE TYPE "PG_ContactDocumentType" AS ENUM ('TAX', 'OTHER');

-- CreateEnum
CREATE TYPE "PG_DimensionType" AS ENUM ('DEPARTMENT', 'CLASS', 'LOCATION');

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "entityType" "PG_EntityType" NOT NULL DEFAULT 'BUSINESS',
    "externalAccountId" TEXT NOT NULL,
    "paymentInstrumentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "authorizedDate" TIMESTAMP(3) NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "merchantName" TEXT,
    "paymentMethod" TEXT,
    "transactionId" TEXT NOT NULL,
    "refNumber" TEXT,
    "category" TEXT,
    "systemCategory" TEXT,
    "location" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaidBalanceHistory" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "plaidInstituteId" TEXT NOT NULL,
    "currentAccessibleBalance" DECIMAL(12,2) NOT NULL,
    "previousAccessibleBalance" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "currentAvailableBalance" DECIMAL(12,2) NOT NULL,
    "previousAvailableBalance" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "isRealTimeBalance" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaidBalanceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchivedBankTransaction" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "entityType" "PG_EntityType" NOT NULL DEFAULT 'BUSINESS',
    "externalAccountId" TEXT NOT NULL,
    "paymentInstrumentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "authorizedDate" TIMESTAMP(3) NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "merchantName" TEXT,
    "paymentMethod" TEXT,
    "transactionId" TEXT NOT NULL,
    "refNumber" TEXT,
    "category" TEXT,
    "systemCategory" TEXT,
    "location" TEXT,
    "originalCreatedAt" TIMESTAMP(3) NOT NULL,
    "originalUpdatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArchivedBankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "contactId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "netTerm" INTEGER,
    "coaId" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "markAsPaid" JSONB NOT NULL DEFAULT '[]',
    "draftBillId" TEXT,
    "status" "PG_BillStatus" NOT NULL,
    "externalPaymentIds" JSONB NOT NULL DEFAULT '[]',
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillLine" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "description" TEXT,
    "itemId" TEXT,
    "coaId" TEXT,
    "lineNumber" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "locationId" TEXT,
    "departmentId" TEXT,
    "classId" TEXT,

    CONSTRAINT "BillLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DraftBill" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "contactId" TEXT,
    "refNo" TEXT,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2),
    "discount" DECIMAL(12,2),
    "netTerm" INTEGER,
    "mailBoxId" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "lines" JSONB NOT NULL DEFAULT '[]',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "type" "PG_DraftType" NOT NULL,
    "status" "PG_DraftStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DraftBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnparsedBill" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "externalContactId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "externalCoaId" TEXT,
    "status" "PG_BillStatus" NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "source" "PG_EntrySource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "UnparsedBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChartOfAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseCurrency" TEXT NOT NULL DEFAULT 'USD',
    "parentAccountType" "PG_ParentAccountType" NOT NULL,
    "accountNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "ChartOfAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "secondaryEmails" JSONB NOT NULL DEFAULT '[]',
    "taxId" TEXT,
    "addresses" JSONB NOT NULL DEFAULT '{}',
    "phones" JSONB NOT NULL DEFAULT '{}',
    "isCustomer" BOOLEAN NOT NULL DEFAULT false,
    "isVendor" BOOLEAN NOT NULL DEFAULT false,
    "isEmployee" BOOLEAN NOT NULL DEFAULT false,
    "is1099Contractor" BOOLEAN NOT NULL DEFAULT false,
    "netTerm" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),
    "recipientPaymentInstrumentId" TEXT,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactDocument" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "entityType" "PG_ContactDocumentEntityType" NOT NULL,
    "documentType" "PG_ContactDocumentType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "cloudFilePath" TEXT NOT NULL,
    "s3BucketURL" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "description" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DbTenant" (
    "id" TEXT NOT NULL,
    "dbName" VARCHAR(60) NOT NULL,
    "businessName" VARCHAR(200) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DbTenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dimension" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "dimensionType" "PG_DimensionType" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "Dimension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "contactId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "poNumber" TEXT,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(12,2) NOT NULL,
    "netTerm" INTEGER,
    "coaId" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "markAsPaid" JSONB NOT NULL DEFAULT '[]',
    "draftInvoiceId" TEXT,
    "status" "PG_InvoiceStatus" NOT NULL,
    "externalPaymentIds" JSONB NOT NULL DEFAULT '[]',
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" TEXT,
    "serviceDate" DATE,
    "itemId" TEXT,
    "coaId" TEXT,
    "lineNumber" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "taxRate" DECIMAL(12,2),
    "taxAmount" DECIMAL(12,2),
    "locationId" TEXT,
    "departmentId" TEXT,
    "classId" TEXT,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DraftInvoice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "contactId" TEXT,
    "refNo" TEXT,
    "poNumber" TEXT,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2),
    "discount" DECIMAL(12,2),
    "netTerm" INTEGER,
    "paymentInstrumentId" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "lines" JSONB NOT NULL DEFAULT '[]',
    "type" "PG_DraftType" NOT NULL,
    "status" "PG_DraftStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DraftInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnparsedInvoice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "externalContactId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(12,2) NOT NULL,
    "externalCoaId" TEXT,
    "status" "PG_InvoiceStatus" NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "source" "PG_EntrySource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalCreatedAt" TIMESTAMP(3) NOT NULL,
    "externalUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnparsedInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "name" TEXT NOT NULL,
    "type" "PG_ItemType" NOT NULL DEFAULT 'UNKNOWN',
    "itemCode" TEXT,
    "salePrice" DECIMAL(12,2) NOT NULL,
    "purchasePrice" DECIMAL(12,2) NOT NULL,
    "isSold" BOOLEAN NOT NULL DEFAULT false,
    "isPurchased" BOOLEAN NOT NULL DEFAULT false,
    "incomeCOAId" TEXT,
    "expenseCOAId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillPaymentRequest" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "status" "PG_PaymentRequestStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillPaymentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoicePaymentRequest" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "status" "PG_PaymentRequestStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoicePaymentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchemaTenant" (
    "id" TEXT NOT NULL,
    "schemaName" VARCHAR(60) NOT NULL,
    "businessName" VARCHAR(200) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchemaTenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCredit" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "externalId" TEXT,
    "contactId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "status" "PG_BillStatus" NOT NULL,
    "coaId" TEXT,
    "source" "PG_EntrySource" NOT NULL,
    "syncStatus" "PG_SyncStatus" NOT NULL,
    "syncError" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "VendorCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCreditLine" (
    "id" TEXT NOT NULL,
    "vendorCreditId" TEXT NOT NULL,
    "description" TEXT,
    "itemId" TEXT,
    "coaId" TEXT,
    "lineNumber" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "VendorCreditLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCreditBillMapping" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "vendorCreditId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorCreditBillMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankTransaction_entityId_idx" ON "BankTransaction"("entityId");

-- CreateIndex
CREATE INDEX "BankTransaction_entityId_paymentInstrumentId_transactionDat_idx" ON "BankTransaction"("entityId", "paymentInstrumentId", "transactionDate");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_entityId_externalAccountId_transactionId_key" ON "BankTransaction"("entityId", "externalAccountId", "transactionId");

-- CreateIndex
CREATE INDEX "PlaidBalanceHistory_entityId_idx" ON "PlaidBalanceHistory"("entityId");

-- CreateIndex
CREATE INDEX "ArchivedBankTransaction_entityId_idx" ON "ArchivedBankTransaction"("entityId");

-- CreateIndex
CREATE INDEX "ArchivedBankTransaction_entityId_paymentInstrumentId_transa_idx" ON "ArchivedBankTransaction"("entityId", "paymentInstrumentId", "transactionDate");

-- CreateIndex
CREATE INDEX "Bill_businessId_idx" ON "Bill"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_businessId_externalId_key" ON "Bill"("businessId", "externalId");

-- CreateIndex
CREATE INDEX "BillLine_billId_idx" ON "BillLine"("billId");

-- CreateIndex
CREATE INDEX "DraftBill_businessId_idx" ON "DraftBill"("businessId");

-- CreateIndex
CREATE INDEX "UnparsedBill_businessId_idx" ON "UnparsedBill"("businessId");

-- CreateIndex
CREATE INDEX "ChartOfAccount_businessId_idx" ON "ChartOfAccount"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "ChartOfAccount_businessId_externalId_key" ON "ChartOfAccount"("businessId", "externalId");

-- CreateIndex
CREATE INDEX "Contact_businessId_idx" ON "Contact"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_businessId_externalId_isCustomer_key" ON "Contact"("businessId", "externalId", "isCustomer");

-- CreateIndex
CREATE INDEX "ContactDocument_contactId_idx" ON "ContactDocument"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "DbTenant_dbName_key" ON "DbTenant"("dbName");

-- CreateIndex
CREATE INDEX "Dimension_businessId_idx" ON "Dimension"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "Dimension_businessId_externalId_dimensionType_key" ON "Dimension"("businessId", "externalId", "dimensionType");

-- CreateIndex
CREATE INDEX "Invoice_businessId_idx" ON "Invoice"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_businessId_externalId_key" ON "Invoice"("businessId", "externalId");

-- CreateIndex
CREATE INDEX "InvoiceLine_invoiceId_idx" ON "InvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "DraftInvoice_businessId_idx" ON "DraftInvoice"("businessId");

-- CreateIndex
CREATE INDEX "UnparsedInvoice_businessId_idx" ON "UnparsedInvoice"("businessId");

-- CreateIndex
CREATE INDEX "Item_businessId_idx" ON "Item"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "Item_businessId_externalId_key" ON "Item"("businessId", "externalId");

-- CreateIndex
CREATE INDEX "BillPaymentRequest_businessId_idx" ON "BillPaymentRequest"("businessId");

-- CreateIndex
CREATE INDEX "InvoicePaymentRequest_businessId_idx" ON "InvoicePaymentRequest"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "SchemaTenant_schemaName_key" ON "SchemaTenant"("schemaName");

-- CreateIndex
CREATE INDEX "VendorCredit_businessId_idx" ON "VendorCredit"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorCredit_businessId_externalId_key" ON "VendorCredit"("businessId", "externalId");

-- CreateIndex
CREATE INDEX "VendorCreditLine_vendorCreditId_idx" ON "VendorCreditLine"("vendorCreditId");

-- CreateIndex
CREATE INDEX "VendorCreditBillMapping_businessId_idx" ON "VendorCreditBillMapping"("businessId");

-- CreateIndex
CREATE INDEX "VendorCreditBillMapping_vendorCreditId_idx" ON "VendorCreditBillMapping"("vendorCreditId");

-- CreateIndex
CREATE INDEX "VendorCreditBillMapping_billId_idx" ON "VendorCreditBillMapping"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorCreditBillMapping_vendorCreditId_billId_key" ON "VendorCreditBillMapping"("vendorCreditId", "billId");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_draftBillId_fkey" FOREIGN KEY ("draftBillId") REFERENCES "DraftBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftBill" ADD CONSTRAINT "DraftBill_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactDocument" ADD CONSTRAINT "ContactDocument_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_draftInvoiceId_fkey" FOREIGN KEY ("draftInvoiceId") REFERENCES "DraftInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Dimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftInvoice" ADD CONSTRAINT "DraftInvoice_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_incomeCOAId_fkey" FOREIGN KEY ("incomeCOAId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_expenseCOAId_fkey" FOREIGN KEY ("expenseCOAId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPaymentRequest" ADD CONSTRAINT "BillPaymentRequest_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePaymentRequest" ADD CONSTRAINT "InvoicePaymentRequest_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCredit" ADD CONSTRAINT "VendorCredit_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCredit" ADD CONSTRAINT "VendorCredit_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCreditLine" ADD CONSTRAINT "VendorCreditLine_vendorCreditId_fkey" FOREIGN KEY ("vendorCreditId") REFERENCES "VendorCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCreditLine" ADD CONSTRAINT "VendorCreditLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCreditLine" ADD CONSTRAINT "VendorCreditLine_coaId_fkey" FOREIGN KEY ("coaId") REFERENCES "ChartOfAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCreditBillMapping" ADD CONSTRAINT "VendorCreditBillMapping_vendorCreditId_fkey" FOREIGN KEY ("vendorCreditId") REFERENCES "VendorCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCreditBillMapping" ADD CONSTRAINT "VendorCreditBillMapping_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
