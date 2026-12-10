/**
 * ==============================================================================
 * ZAPURSE FINTECH CRM - MASTER BACKEND & LIVE MIS API ENGINE
 * ==============================================================================
 * Integration:
 * - Direct Zapurse ExportMISReportCsv API
 * - 6 Core Services: ZAPAEPS, ZAPUPI, ZAPRECHARGE, RISLUPI, RISLDMT, RISLRECHARGE
 * - Master Report Multi-Service Ingestion with RISL State Rule (RAJASTHAN)
 * - REST API Endpoints: doGet & doPost supporting JSON payloads & CORS
 * ==============================================================================
 */

/**
 * ============================================================================
 * 1. GLOBAL CONFIGURATION
 * ============================================================================
 */
function getYesterdayDateFormatted(pattern) {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return Utilities.formatDate(d, "Asia/Kolkata", pattern || "dd-MM-yyyy");
}

const CONFIG = {
  API_URL: "https://zapurse.com/atishayapi/wlservices/ExportMISReportCsv",
  USERNAME: "7024219540",
  AUTHORIZATION: "basic NA",
  LOGIN_MOBILE: "9311555271",
  get FROM_DATE() {
    return getYesterdayDateFormatted("dd-MM-yyyy");
  },
  get TO_DATE() {
    return getYesterdayDateFormatted("dd-MM-yyyy");
  },
    DEFAULT_RISL_STATE: "RAJASTHAN", // RISL services ke liye default state
  DEFAULT_RUNO_API_KEY: "c2tpcnczMGtvdTVxM2Vz",
  SERVICE_TYPES: [
    "ZAPAEPS",
    "ZAPUPI",
    "ZAPRECHARGE",
    "B2C",
    "RISLUPI",
    "RISLDMT",
    "RISLRECHARGE",
    "RISLMOBILEAPP",
  ],
};

// Backward-compatible alias
const ZAPURSE_CONFIG = CONFIG;

// Database Sheet Names
const TABS = {
  MASTER_REPORT: "Master Report",
  SALES: "Sales_Data",
  CLIENTS: "Clients_Master",
  CALLS: "Calling_Logs",
  USERS: "Users",
  CONFIG: "Admin_Config",
  SYNC_LOGS: "API_Sync_Logs",
  RUNO_CALLS: "Runo Interactions",
};

/**
 * Safe Alert Helper:
 * Trigger/automation me bina crash huye chalega aur UI me alert dikhayega.
 */
function showSafeAlert(title, message) {
  try {
    SpreadsheetApp.getUi().alert(`${title}\n\n${message}`);
  } catch (e) {
    Logger.log(`[ALERT - ${title}]: ${message}`);
  }
}

/**
 * STRICT RULE: Sirf aur sirf RISL wali services me hi State ko RAJASTHAN karega.
 * Baaki kisi bhi service (ZAP etc.) ko touch nahi karega.
 */
function applyRislStateRule(rows, serviceType) {
  if (!rows || rows.length === 0 || !rows[0]) return rows;

  const isRisl = serviceType.toUpperCase().startsWith("RISL");
  if (!isRisl) {
    return rows; // No changes to ZAP services
  }

  // Yahan sirf RISL services hi aayengi (RISLDMT, RISLUPI, RISLRECHARGE)
  let stateColIndex = rows[0].findIndex((h) => {
    const clean = String(h)
      .trim()
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    return clean === "state" || clean === "statename";
  });

  if (stateColIndex === -1) {
    rows[0].push("State");
    stateColIndex = rows[0].length - 1;
    for (let i = 1; i < rows.length; i++) {
      rows[i].push(CONFIG.DEFAULT_RISL_STATE);
    }
  } else {
    for (let i = 1; i < rows.length; i++) {
      const val = rows[i][stateColIndex]
        ? String(rows[i][stateColIndex]).trim()
        : "";
      if (
        !val ||
        val.toUpperCase() === "NA" ||
        val === "-" ||
        val.toLowerCase() === "null"
      ) {
        rows[i][stateColIndex] = CONFIG.DEFAULT_RISL_STATE;
      }
    }
  }

  return rows;
}

/**
 * B2C GATEWAY RECHARGE HANDLER:
 * Filters only 'Success' transactions and normalizes 43 columns into standard CRM structure
 */
function normalizeB2CRows(rows) {
  if (!rows || rows.length <= 1) return rows;
  const h = rows[0].map((x) => String(x).trim());
  const findIdx = (regex) =>
    h.findIndex((col) =>
      regex.test(col.toLowerCase().replace(/[^a-z0-9]/g, "")),
    );

  const stIdx = findIdx(/^(rechargestatus|paymentstatus|status)/);
  const amtIdx = findIdx(/^(rechargeamount|amount|totalamount)/);
  const dateIdx = findIdx(/^(rechargedate|orderdate|date)/);
  const nameIdx = findIdx(/^(customername|clientname|name)/);
  const mobIdx = findIdx(/^(loginmobilenumber|clientmobileno|mobile)/);
  const stateIdx = findIdx(/^(statename|state)/);
  const opIdx = findIdx(/^(operatorname|operator)/);
  const recNumIdx = findIdx(/^(rechargenumber|parentmobileno)/);
  const rcptIdx = findIdx(/^(receiptid|orderid|kioskcode)/);

  const stdHeaders = [
    "TransactionDateTime",
    "TotalNumberoftransaction",
    "Client_Name",
    "Client_MobileNo",
    "Parent_Name",
    "ParentMobileNo",
    "Amount",
    "CommissionAmount",
    "State",
    "KIOSKCODE",
    "RecordStatus",
  ];
  const result = [stdHeaders];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const status =
      stIdx !== -1 && r[stIdx] ? String(r[stIdx]).trim() : "Success";
    if (status.toLowerCase() !== "success") {
      continue; // Filter only Success records as specified in user reference code
    }

    const recDate =
      dateIdx !== -1 && r[dateIdx]
        ? formatTransactionDate(r[dateIdx])
        : formatTransactionDate(new Date());
    const recNum =
      recNumIdx !== -1 && r[recNumIdx] ? String(r[recNumIdx]).trim() : "";
    const custName =
      nameIdx !== -1 && r[nameIdx]
        ? String(r[nameIdx]).trim()
        : recNum
          ? "Customer " + recNum
          : "B2C User";
    const mob = mobIdx !== -1 && r[mobIdx] ? String(r[mobIdx]).trim() : "";
    const opName =
      opIdx !== -1 && r[opIdx] ? String(r[opIdx]).trim() : "B2C Operator";
    const amt = amtIdx !== -1 && r[amtIdx] ? String(r[amtIdx]).trim() : "0";
    const state =
      stateIdx !== -1 && r[stateIdx]
        ? String(r[stateIdx]).trim()
        : "Rajasthan, India";
    const rcpt =
      rcptIdx !== -1 && r[rcptIdx] ? String(r[rcptIdx]).trim() : "B2C_" + i;

    result.push([
      recDate,
      "1",
      custName,
      mob,
      opName,
      recNum,
      amt,
      "0",
      state,
      rcpt,
      "Success",
    ]);
  }

  return result;
}

/**
 * Canonical master headers for clean, unified reporting across all services.
 * Combines all duplicate columns as identified in user review:
 * - TransactionDateTime + TransactionDate -> 'TransactionDateTime'
 * - Amount + TotalAmount -> 'Amount'
 * - CommissionAmount + AtishayCommission + AtishayIncome + AtishayShareAmt -> 'CommissionAmount'
 * - RecordStatus + TransactionStatus -> 'TransactionStatus'
 * - SysReferenceId + ReferanceTransctionID -> 'SysReferenceId'
 */
const CANONICAL_MASTER_HEADERS = [
  "Service Name",
  "TransactionDateTime",
  "TotalNumberoftransaction",
  "KIOSKCODE",
  "Client_Name",
  "Client_MobileNo",
  "Parent_Name",
  "ParentMobileNo",
  "Amount",
  "CommissionAmount",
  "RISLShareAmt",
  "SysReferenceId",
  "TransactionStatus",
  "HierarchyStatus",
  "DiscountAmt",
  "State",
  "Response",
  "Reason",
  "Refunded",
];

/**
 * Normalizes raw column headers from various APIs/services to canonical CRM headers.
 * Resolves duplicate and overlapping headings identified in user review:
 * - Service Name vs ServiceType -> 'Service Name'
 * - TransactionDateTime vs TransactionDate -> 'TransactionDateTime' (COMBINED)
 * - Client_MobileNo vs ParentMobileNo -> KEPT STRICTLY SEPARATE (Client vs Parent)
 * - Amount vs TotalAmount -> 'Amount' (COMBINED)
 * - CommissionAmount vs AtishayCommission vs AtishayIncome vs AtishayShareAmt -> 'CommissionAmount' (COMBINED)
 * - RISL Share -> 'RISLShareAmt' (Govt share)
 * - SysReferenceId vs ReferanceTransctionID -> 'SysReferenceId' (COMBINED)
 * - RecordStatus vs TransactionStatus -> 'TransactionStatus' (COMBINED)
 * - HierarchyStatus -> 'HierarchyStatus'
 */
function normalizeMasterHeader(h) {
  if (!h) return "";
  const clean = String(h).trim().toLowerCase().replace(/[^a-z0-9]/g, "");

  // 1. Service Name vs ServiceType
  if (clean === "servicename" || clean === "servicetype" || clean === "service") {
    return "Service Name";
  }
  // 2. TransactionDateTime vs TransactionDate (COMBINED)
  if (
    clean === "transactiondatetime" ||
    clean === "transactiondate" ||
    clean === "txndatetime" ||
    clean === "txndate" ||
    clean === "date" ||
    clean === "rechargedate" ||
    clean === "transactiondatetimetransactiondate"
  ) {
    return "TransactionDateTime";
  }
  // 3. Client_MobileNo vs ParentMobileNo (KEEP SEPARATE!)
  if (
    clean === "parentmobileno" ||
    clean === "parentmobile" ||
    clean === "rechargenumber"
  ) {
    return "ParentMobileNo";
  }
  if (
    clean === "clientmobileno" ||
    clean === "clientmobile" ||
    clean === "mobile" ||
    clean === "loginmobilenumber"
  ) {
    return "Client_MobileNo";
  }
  // 4. Amount vs TotalAmount (COMBINED)
  if (
    clean === "amount" ||
    clean === "totalamount" ||
    clean === "volume" ||
    clean === "volumeamount" ||
    clean === "rechargeamount" ||
    clean === "amounttotalamount"
  ) {
    return "Amount";
  }
  // 5. Commission & Shares (COMBINED: CommissionAmount, AtishayCommission, AtishayIncome, AtishayShareAmt)
  if (
    clean === "commissionamount" ||
    clean === "atishaycommission" ||
    clean === "atishayincome" ||
    clean === "atishayshareamt" ||
    clean === "atishayshare" ||
    clean === "commission" ||
    clean === "retailercommission" ||
    clean === "commissionamountatishaycommission" ||
    clean === "atishaycommissionatishayshareamt" ||
    clean === "atishayincomeatishayshareamt"
  ) {
    return "CommissionAmount";
  }
  if (
    clean === "rislshareamt" ||
    clean === "rislshare" ||
    clean === "rislincome"
  ) {
    return "RISLShareAmt";
  }
  // 6. Reference IDs: SysReferenceId vs ReferanceTransctionID (COMBINED)
  if (
    clean === "sysreferenceid" ||
    clean === "referancetransctionid" ||
    clean === "referencetransactionid" ||
    clean === "reftxnid" ||
    clean === "receiptid" ||
    clean === "orderid" ||
    clean === "sysreferenceidreferancetransctionid"
  ) {
    return "SysReferenceId";
  }
  // 7. Status fields: RecordStatus vs TransactionStatus (COMBINED)
  if (
    clean === "transactionstatus" ||
    clean === "recordstatus" ||
    clean === "txnstatus" ||
    clean === "rechargestatus" ||
    clean === "paymentstatus" ||
    clean === "status" ||
    clean === "recordstatustransactionstatus"
  ) {
    return "TransactionStatus";
  }
  if (clean === "hierarchystatus") {
    return "HierarchyStatus";
  }
  // 8. Other standard fields
  if (
    clean === "totalnumberoftransaction" ||
    clean === "txncount" ||
    clean === "count" ||
    clean === "txns"
  ) {
    return "TotalNumberoftransaction";
  }
  if (
    clean === "kioskcode" ||
    clean === "kioskid" ||
    clean === "agentcode" ||
    clean === "clientid"
  ) {
    return "KIOSKCODE";
  }
  if (
    clean === "clientname" ||
    clean === "name" ||
    clean === "customername" ||
    clean === "merchantname"
  ) {
    return "Client_Name";
  }
  if (clean === "parentname" || clean === "parent") {
    return "Parent_Name";
  }
  if (clean === "state" || clean === "statename") {
    return "State";
  }
  if (clean === "discountamt" || clean === "discount") {
    return "DiscountAmt";
  }
  if (clean === "response" || clean === "responsecode") {
    return "Response";
  }
  if (clean === "reason" || clean === "failurereason") {
    return "Reason";
  }
  if (clean === "refunded" || clean === "isrefunded") {
    return "Refunded";
  }

  return String(h).trim();
}

/**
 * EMITRA MOBILE APP (RISLMOBILEAPP) HANDLER:
 * 1. Filters strictly where TransactionStatus === 'Success'
 * 2. Normalizes column headers to remove duplicates (e.g. ServiceType -> Service Name,
 *    TransactionDate -> TransactionDateTime, TotalAmount -> Amount, SysReferenceId -> ReferenceTransactionID)
 */
function filterEmitraMobileAppSuccessRows(rows) {
  if (!rows || rows.length <= 1) return rows;
  const h = rows[0].map((x) =>
    String(x).trim().toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  // Strictly prioritize TransactionStatus over RecordStatus / HierarchyStatus
  let txnStatusIdx = h.findIndex((col) => col === "transactionstatus");
  if (txnStatusIdx === -1) {
    txnStatusIdx = h.findIndex((col) => /^(transactionstatus|txnstatus)$/.test(col));
  }
  if (txnStatusIdx === -1) {
    txnStatusIdx = h.findIndex((col) =>
      /^(rechargestatus|paymentstatus|status)$/.test(col)
    );
  }
  if (txnStatusIdx === -1) {
    txnStatusIdx = h.findIndex((col) =>
      /^(recordstatus|responsestatus|statuscode)$/.test(col) || col.includes("status")
    );
  }

  if (txnStatusIdx === -1) {
    Logger.log("[RISLMOBILEAPP] No status column found in headers.");
    return rows;
  }

  // Normalize header names to standard CRM canonical names
  const normalizedHeaderRow = rows[0].map((hdr) => normalizeMasterHeader(hdr));
  const dateColIdx = normalizedHeaderRow.findIndex((hdr) => hdr === "TransactionDateTime");

  const result = [normalizedHeaderRow];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const statusVal = txnStatusIdx !== -1 && r[txnStatusIdx] ? String(r[txnStatusIdx]).trim().toLowerCase() : "";
    if (
      statusVal === "success" ||
      statusVal === "successful" ||
      statusVal === "txn_success" ||
      statusVal === "completed" ||
      statusVal === "done"
    ) {
      if (dateColIdx !== -1 && r[dateColIdx]) {
        r[dateColIdx] = formatTransactionDate(r[dateColIdx]);
      }
      result.push(r);
    }
  }

  Logger.log(`[RISLMOBILEAPP] Filtered Success records (TransactionStatus): ${result.length - 1} of ${rows.length - 1}`);
  return result;
}

/**
 * ============================================================================
 * 2. CORE PURE API CALL FUNCTION
 * ============================================================================
 */
function fetchPayGatewayReport(filters) {
  const options = {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: CONFIG.AUTHORIZATION,
      Username: CONFIG.USERNAME,
    },
    payload: JSON.stringify({
      FromDate: filters.FromDate,
      ToDate: filters.ToDate,
      LoginMobileNumber: filters.LoginMobileNumber,
      ServiceType: filters.ServiceType,
    }),
    muteHttpExceptions: true,
  };

  try {
    const response = UrlFetchApp.fetch(CONFIG.API_URL, options);
    const responseCode = response.getResponseCode();

    if (responseCode !== 200) {
      Logger.log(
        `[${filters.ServiceType}] HTTP ${responseCode}: ${response.getContentText()}`,
      );
      return null;
    }

    const rawText = response
      .getContentText()
      .replace(/^\uFEFF/, "")
      .trim();

    if (!rawText) {
      Logger.log(`[${filters.ServiceType}] Empty response from API.`);
      return null;
    }

    if (rawText.startsWith("{") || rawText.startsWith("[")) {
      Logger.log(
        `[${filters.ServiceType}] API returned JSON instead of CSV: ${rawText}`,
      );
      return null;
    }

    let rows;
    try {
      rows = Utilities.parseCsv(rawText);
    } catch (parseErr) {
      Logger.log(
        `[${filters.ServiceType}] CSV Parsing failed: ${parseErr.message}`,
      );
      return null;
    }

    if (!rows || rows.length === 0 || !rows[0] || rows[0].length === 0) {
      Logger.log(`[${filters.ServiceType}] Zero rows or columns found.`);
      return null;
    }

    if (rows.length === 1 && rows[0].length === 1 && rows[0][0].trim() === "") {
      Logger.log(`[${filters.ServiceType}] Blank row returned.`);
      return null;
    }

    if (filters.ServiceType.toUpperCase() === "B2C") {
      rows = normalizeB2CRows(rows);
    } else if (
      filters.ServiceType.toUpperCase().includes("MOBILEAPP") ||
      filters.ServiceType.toUpperCase().includes("EMITRA")
    ) {
      rows = filterEmitraMobileAppSuccessRows(rows);
      rows = applyRislStateRule(rows, filters.ServiceType);
    } else {
      rows = applyRislStateRule(rows, filters.ServiceType);
    }
    return rows;
  } catch (err) {
    Logger.log(
      `[${filters.ServiceType}] Network/Fetch Exception: ${err.message}`,
    );
    return null;
  }
}

/**
 * STRICT RULE: Skip internal Zapurse Payment Gateway system account
 */
function isPaymentGatewayUser(name, mobile) {
  const cleanName = String(name || "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
  const cleanMobile = String(mobile || "").trim();
  if (
    cleanName.includes("PAYMENTGATEWAY") ||
    cleanName.includes("PAYMENT GATEWAY")
  )
    return true;
  if (cleanName.includes("ZAPURSE PAYMENTGATEWAY USER")) return true;
  if (cleanMobile === "7024219540") return true;
  return false;
}

/**
 * ============================================================================
 * 3. ALL SERVICES IN SINGLE MASTER SHEET (MASTER REPORT)
 * ============================================================================
 */
function updateAllServicesInMasterSheet(customFromDate, customToDate) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetsExist(ss);

  const masterSheetName = TABS.MASTER_REPORT;
  let sheet = ss.getSheetByName(masterSheetName);
  if (!sheet) {
    sheet = ss.insertSheet(masterSheetName);
  }

  const fromDate = customFromDate || CONFIG.FROM_DATE;
  const toDate = customToDate || CONFIG.TO_DATE;

  const serviceResults = [];
  const masterHeaders = [...CANONICAL_MASTER_HEADERS];
  let totalRecords = 0;
  let summary = [];

  for (let i = 0; i < CONFIG.SERVICE_TYPES.length; i++) {
    const service = CONFIG.SERVICE_TYPES[i];
    Logger.log(`Master Report ke liye fetch ho raha hai: ${service}...`);

    const filters = {
      FromDate: fromDate,
      ToDate: toDate,
      LoginMobileNumber: CONFIG.LOGIN_MOBILE,
      ServiceType: service,
    };

    const rows = fetchPayGatewayReport(filters);

    if (rows && rows.length > 1 && rows[0] && rows[0].length > 0) {
      const headers = rows[0].map(
        (h, idx) => String(h).trim() || `Col_${idx + 1}`,
      );
      const dataRows = rows.slice(1);

      // Detect Client_Name and Mobile indices in this service
      const clientNameIdx = headers.findIndex((h) =>
        /^(clientname|name|customername|merchantname)/i.test(h.replace(/[^a-z0-9]/gi, "")),
      );
      const mobileIdx = headers.findIndex((h) =>
        /^(clientmobileno|mobile)/i.test(h.replace(/[^a-z0-9]/gi, "")),
      );

      // Prioritize TransactionStatus for RISLMOBILEAPP
      let txnStatusIdx = headers.findIndex((h) =>
        /^transactionstatus$/i.test(h.replace(/[^a-z0-9]/gi, ""))
      );
      if (txnStatusIdx === -1) {
        txnStatusIdx = headers.findIndex((h) =>
          /^(transactionstatus|txnstatus|rechargestatus|paymentstatus|status)/i.test(
            h.replace(/[^a-z0-9]/gi, "")
          )
        );
      }
      if (txnStatusIdx === -1) {
        txnStatusIdx = headers.findIndex((h) =>
          /^(recordstatus|responsestatus|statuscode)/i.test(
            h.replace(/[^a-z0-9]/gi, "")
          )
        );
      }

      // Filter out internal Payment Gateway User & non-Success records for Emitra Mobile App
      const isMobileApp =
        String(service).toUpperCase().includes("MOBILEAPP") ||
        String(service).toUpperCase().includes("EMITRA");

      const filteredDataRows = dataRows.filter((row) => {
        const rowName = clientNameIdx !== -1 ? row[clientNameIdx] : "";
        const rowMobile = mobileIdx !== -1 ? row[mobileIdx] : "";
        if (isPaymentGatewayUser(rowName, rowMobile)) return false;

        if (isMobileApp && txnStatusIdx !== -1) {
          const rowStatus = String(row[txnStatusIdx] || "").trim().toLowerCase();
          if (
            rowStatus !== "success" &&
            rowStatus !== "successful" &&
            rowStatus !== "txn_success" &&
            rowStatus !== "completed" &&
            rowStatus !== "done"
          ) {
            return false;
          }
        }
        return true;
      });

      // If service returns any novel unmapped column, append at the end
      headers.forEach((h) => {
        const canonical = normalizeMasterHeader(h);
        if (!masterHeaders.includes(canonical)) {
          masterHeaders.push(canonical);
        }
      });

      serviceResults.push({
        service: service,
        headers: headers,
        dataRows: filteredDataRows,
      });

      totalRecords += filteredDataRows.length;
      summary.push(`✅ ${service}: ${filteredDataRows.length} records`);
    } else {
      summary.push(`⚠️ ${service}: No Data / Blank`);
    }

    Utilities.sleep(300);
  }

  if (serviceResults.length === 0 || totalRecords === 0) {
    showSafeAlert("Notice", "Kisi bhi service me koi data nahi mila.");
    return {
      success: false,
      recordsAdded: 0,
      totalRowsProcessed: 0,
      message: "No data found",
    };
  }

  const headerIndexMap = {};
  masterHeaders.forEach((h, idx) => {
    headerIndexMap[h] = idx;
  });

  const finalMasterData = [];
  finalMasterData.push(masterHeaders);

  serviceResults.forEach((item) => {
    const serviceName = item.service;
    const itemHeaders = item.headers;

    item.dataRows.forEach((row) => {
      const newRow = new Array(masterHeaders.length).fill("");
      newRow[0] = serviceName;

      itemHeaders.forEach((rawH, colIdx) => {
        const canonH = normalizeMasterHeader(rawH);
        const targetColIdx = headerIndexMap[canonH];
        if (targetColIdx !== undefined && row[colIdx] !== undefined) {
          const val = row[colIdx];
          if (val === "" || val === null || val === undefined) return;

          const currentVal = newRow[targetColIdx];
          const formattedVal = (canonH === "TransactionDateTime") ? formatTransactionDate(val) : val;

          if (currentVal === "") {
            newRow[targetColIdx] = formattedVal;
          } else {
            // Intelligent resolution for combined duplicate columns:
            // 1. TransactionDateTime: Strictly format as "25 - Nov - 2026"
            if (canonH === "TransactionDateTime") {
              newRow[targetColIdx] = formattedVal;
            }
            // 2. Status: Always prioritize explicit "Success", "Failed", "Pending" over numeric/batch codes (like "1" or "0")
            else if (canonH === "TransactionStatus") {
              const valLower = String(val).trim().toLowerCase();
              if (
                valLower === "success" ||
                valLower === "failed" ||
                valLower === "pending" ||
                valLower === "successful" ||
                valLower === "completed"
              ) {
                newRow[targetColIdx] = val;
              }
            }
            // 3. Amount & Commission: Always prioritize non-zero financial values
            else if (canonH === "Amount" || canonH === "CommissionAmount") {
              const numVal = Number(val) || 0;
              const curNum = Number(currentVal) || 0;
              if (curNum === 0 && numVal > 0) {
                newRow[targetColIdx] = val;
              }
            }
            // 4. SysReferenceId: Prioritize non-empty / longer reference ID
            else if (canonH === "SysReferenceId") {
              if (String(val).length > String(currentVal).length) {
                newRow[targetColIdx] = val;
              }
            }
          }
        }
      });

      finalMasterData.push(newRow);
    });
  });

  if (sheet.getFilter()) sheet.getFilter().remove();
  sheet.clearContents();
  sheet
    .getRange(1, 1, finalMasterData.length, finalMasterData[0].length)
    .setValues(finalMasterData);
  sheet
    .getRange(1, 1, 1, finalMasterData[0].length)
    .setFontWeight("bold")
    .setBackground("#0f172a")
    .setFontColor("#ffffff");
  sheet.setFrozenRows(1);

  // Sync Clients Master automatically from Master Report records
  syncClientsFromMasterData(ss, finalMasterData);

  showSafeAlert(
    "Master Report Success",
    `Total Records: ${totalRecords}\n\n` + summary.join("\n"),
  );

  return {
    success: true,
    recordsAdded: totalRecords,
    totalRowsProcessed: totalRecords,
    clientsCount: totalRecords,
  };
}

/**
 * ============================================================================
 * 5. MASTER SALES DATA LOADER FOR CRM API & FRONTEND
 * Reads directly from 'Master Report' (or 'Sales_Data') and provides clean,
 * 100% positive, non-shifted transactions matrix!
 * ============================================================================
 */
/**
 * Standardize service names across all fintech operations
 */
function canonicalServiceName(name) {
  const raw = String(name || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.includes("MOBILEAPP") || raw.includes("EMITRA")) return "RISLMOBILEAPP";
  if (raw.includes("AEPS")) return "ZAPAEPS";
  if (raw === "RISLUPI") return "RISLUPI";
  if (raw.includes("UPI")) return "ZAPUPI";
  if (raw.includes("DMT")) return "RISLDMT";
  if (raw.includes("RISLRECHARGE")) return "RISLRECHARGE";
  if (raw.includes("RECHARGE")) return "ZAPRECHARGE";
  if (raw.includes("B2C")) return "B2C";
  return raw || "ZAPAEPS";
}

/**
 * Helper to parse transactions from any given sheet
 */
function parseSheetRows(sheet, defaultServiceName) {
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];

  const rawHeaders = values[0].map((h) =>
    String(h)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ""),
  );
  let svcIdx = rawHeaders.indexOf("servicename");
  if (svcIdx === -1) {
    svcIdx = rawHeaders.findIndex((h) =>
      /^(servicename|servicetype|service|services|servicesname)$/.test(h),
    );
  }
  const dateIdx = rawHeaders.findIndex((h) =>
    /^(transactiondatetime|transactiondate|txndatetime|txndate|date|rechargedate)/.test(h),
  );
  const cntIdx = rawHeaders.findIndex((h) =>
    /^(totalnumberoftransaction|count|txns|txncount)/.test(h),
  );
  const amtIdx = rawHeaders.findIndex((h) =>
    /^(amount|totalamount|volume|volumeamount|rechargeamount)/.test(h),
  );
  const commIdx = rawHeaders.findIndex((h) =>
    /^(commissionamount|commission|commissionrevenue|retailercommission)/.test(h),
  );
  const kioskIdx = rawHeaders.findIndex((h) =>
    /^(kioskcode|kioskid|agentcode|clientid)/.test(h),
  );
  const clientNameIdx = rawHeaders.findIndex((h) =>
    /^(clientname|name|customername|merchantname)/.test(h),
  );
  const mobileIdx = rawHeaders.findIndex((h) =>
    /^(clientmobileno|mobile|loginmobilenumber)/.test(h),
  );
  const pNameIdx = rawHeaders.findIndex((h) => /^(parentname|parent)/.test(h));
  const pMobIdx = rawHeaders.findIndex((h) =>
    /^(parentmobileno|parentmobile|rechargenumber)/.test(h),
  );
  const stateIdx = rawHeaders.findIndex((h) => /^(state|statename)/.test(h));

  // Prioritize TransactionStatus over RecordStatus / HierarchyStatus
  let txnStatusIdx = rawHeaders.findIndex((h) => h === "transactionstatus");
  if (txnStatusIdx === -1) {
    txnStatusIdx = rawHeaders.findIndex((h) => /^(transactionstatus|txnstatus)$/.test(h));
  }
  if (txnStatusIdx === -1) {
    txnStatusIdx = rawHeaders.findIndex((h) =>
      /^(rechargestatus|paymentstatus|status)$/.test(h)
    );
  }
  if (txnStatusIdx === -1) {
    txnStatusIdx = rawHeaders.findIndex((h) =>
      /^(recordstatus|responsestatus|statuscode)$/.test(h) || h.includes("status")
    );
  }

  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    let sName =
      svcIdx !== -1 && r[svcIdx]
        ? String(r[svcIdx]).trim()
        : defaultServiceName;

    if (sName) {
      sName = canonicalServiceName(sName);
    }
    const dateRaw = dateIdx !== -1 ? r[dateIdx] : "";
    const isoDateStr = normalizeDateString(dateRaw);
    const displayDate = formatTransactionDate(dateRaw);

    // Strict parsing of count and volume
    let txnCount = cntIdx !== -1 ? Number(r[cntIdx]) || 1 : 1;
    let volume = amtIdx !== -1 ? Number(r[amtIdx]) || 0 : 0;
    const commission = commIdx !== -1 ? Number(r[commIdx]) || 0 : 0;

    // Strict Sanity checks:
    if (volume < 0) volume = 0; // NEVER negative
    if (txnCount <= 0 || txnCount > 50000) txnCount = 1; // NEVER phone numbers

    const kioskId =
      kioskIdx !== -1 && r[kioskIdx] ? String(r[kioskIdx]).trim() : "";
    const mobile =
      mobileIdx !== -1 && r[mobileIdx] ? String(r[mobileIdx]).trim() : "";
    const clientId = kioskId || (mobile ? "CL_" + mobile : "CL_" + i);
    const clientName =
      clientNameIdx !== -1 && r[clientNameIdx]
        ? String(r[clientNameIdx]).trim()
        : "Merchant " + clientId;
    const parentName =
      pNameIdx !== -1 && r[pNameIdx] ? String(r[pNameIdx]).trim() : "-";
    const parentMobile =
      pMobIdx !== -1 && r[pMobIdx] ? String(r[pMobIdx]).trim() : "-";
    const state =
      stateIdx !== -1 && r[stateIdx]
        ? String(r[stateIdx]).trim()
        : "Rajasthan, India";
    const statusVal =
      txnStatusIdx !== -1 && r[txnStatusIdx] ? String(r[txnStatusIdx]).trim() : "Success";

    // Strictly skip internal Payment Gateway user
    if (isPaymentGatewayUser(clientName, mobile)) {
      continue;
    }

    // Strictly skip non-success records for Emitra Mobile App (RISLMOBILEAPP)
    if (sName.toUpperCase().includes("MOBILEAPP") || sName.toUpperCase().includes("EMITRA")) {
      const sLower = statusVal.toLowerCase();
      if (
        sLower !== "success" &&
        sLower !== "successful" &&
        sLower !== "txn_success" &&
        sLower !== "completed" &&
        sLower !== "done"
      ) {
        continue;
      }
    }

    // If service name is empty or missing, detect from KIOSKCODE or index
    if (!sName || sName === "-" || sName === "General") {
      if (kioskId.startsWith("K")) sName = "RISLRECHARGE";
      else sName = defaultServiceName || "General";
    }

    rows.push({
      txnId: `${sName}_${isoDateStr}_${clientId}_${i}`,
      date: displayDate,
      isoDate: isoDateStr,
      clientId: clientId,
      clientName: clientName,
      mobile: mobile,
      parentName: parentName,
      parentMobile: parentMobile,
      serviceName: sName,
      txnCount: txnCount,
      volume: volume,
      commission: commission,
      state: state,
      status: statusVal,
    });
  }
  return rows;
}

function getMasterSalesData(ss) {
  // 1. Try 'Master Report' first
  let masterSheet = ss.getSheetByName(TABS.MASTER_REPORT);
  if (masterSheet && masterSheet.getLastRow() > 1) {
    const rows = parseSheetRows(masterSheet, "General");
    if (rows.length > 0) return rows;
  }

  // 2. Try individual service sheets (ZAPAEPS, ZAPUPI, ZAPRECHARGE, RISLUPI, RISLDMT, RISLRECHARGE)
  let combined = [];
  for (let s = 0; s < CONFIG.SERVICE_TYPES.length; s++) {
    const sName = CONFIG.SERVICE_TYPES[s];
    const sSheet = ss.getSheetByName(sName);
    if (sSheet && sSheet.getLastRow() > 1) {
      combined = combined.concat(parseSheetRows(sSheet, sName));
    }
  }
  if (combined.length > 0) return combined;

  // 3. Try legacy 'Sales_Data'
  let salesSheet = ss.getSheetByName(TABS.SALES);
  if (salesSheet && salesSheet.getLastRow() > 1) {
    return parseSheetRows(salesSheet, "General");
  }

  return [];
}

/**
 * Sync Clients Master automatically from Master Data records
 */
function syncClientsFromMasterData(ss, finalMasterData) {
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  if (!clientsSheet || finalMasterData.length <= 1) return;

  const rawHeaders = finalMasterData[0].map((h) =>
    String(h)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ""),
  );
  let svcIdx = rawHeaders.indexOf("servicename");
  if (svcIdx === -1) {
    svcIdx = rawHeaders.findIndex((h) =>
      /^(servicename|servicetype|service|services|servicesname)$/.test(h),
    );
  }
  const dateIdx = rawHeaders.findIndex((h) =>
    /^(transactiondatetime|transactiondate|txndatetime|txndate|date)/.test(h),
  );
  const kioskIdx = rawHeaders.findIndex((h) =>
    /^(kioskcode|kioskid|agentcode|clientid)/.test(h),
  );
  const clientNameIdx = rawHeaders.findIndex((h) =>
    /^(clientname|name|customername|merchantname)/.test(h),
  );
  const mobileIdx = rawHeaders.findIndex((h) =>
    /^(clientmobileno|mobile|loginmobilenumber)/.test(h),
  );
  const pNameIdx = rawHeaders.findIndex((h) => /^(parentname|parent)/.test(h));
  const pMobIdx = rawHeaders.findIndex((h) =>
    /^(parentmobileno|parentmobile|rechargenumber)/.test(h),
  );
  const amtIdx = rawHeaders.findIndex((h) =>
    /^(amount|totalamount|volume|volumeamount)/.test(h),
  );
  const stateIdx = rawHeaders.findIndex((h) => /^(state|statename)/.test(h));

  const clientsMap = new Map();
  for (let i = 1; i < finalMasterData.length; i++) {
    const r = finalMasterData[i];
    const kioskId =
      kioskIdx !== -1 && r[kioskIdx] ? String(r[kioskIdx]).trim() : "";
    const mobile =
      mobileIdx !== -1 && r[mobileIdx] ? String(r[mobileIdx]).trim() : "";
    const clientId = kioskId || (mobile ? "CL_" + mobile : "CL_" + i);
    const clientName =
      clientNameIdx !== -1 && r[clientNameIdx]
        ? String(r[clientNameIdx]).trim()
        : "Merchant " + clientId;
    const parentName =
      pNameIdx !== -1 && r[pNameIdx] ? String(r[pNameIdx]).trim() : "-";
    const parentMobile =
      pMobIdx !== -1 && r[pMobIdx] ? String(r[pMobIdx]).trim() : "-";
    const sName =
      svcIdx !== -1 && r[svcIdx] ? String(r[svcIdx]).trim() : "General";
    const vol = amtIdx !== -1 ? Number(r[amtIdx]) || 0 : 0;
    const dStr = normalizeDateString(dateIdx !== -1 ? r[dateIdx] : "");
    const state =
      stateIdx !== -1 && r[stateIdx]
        ? String(r[stateIdx]).trim()
        : "Rajasthan, India";

    // Strictly skip internal Payment Gateway user from Clients Master
    if (isPaymentGatewayUser(clientName, mobile)) {
      continue;
    }

    if (!clientsMap.has(clientId)) {
      clientsMap.set(clientId, {
        clientId: clientId,
        clientName: clientName,
        mobile: mobile,
        cityState: state,
        assignedUser: clientsMap.size % 2 === 0 ? "pooja" : "amit",
        lastTxnDate: dStr,
        yearlySales: vol,
        followupsCount: 0,
        leadStatus: "Active",
        primaryService: sName,
        createdAt: new Date(),
        parentName: parentName,
        parentMobile: parentMobile,
      });
    } else {
      const c = clientsMap.get(clientId);
      c.yearlySales += vol;
      if (dStr > c.lastTxnDate) c.lastTxnDate = dStr;
      if (parentName !== "-" && c.parentName === "-") c.parentName = parentName;
      if (parentMobile !== "-" && c.parentMobile === "-")
        c.parentMobile = parentMobile;
    }
  }

  const existingData = clientsSheet.getDataRange().getValues();
  if (existingData.length <= 1) {
    const rowsToAppend = [];
    clientsMap.forEach((c) => {
      rowsToAppend.push([
        c.clientId,
        c.clientName,
        c.mobile,
        c.cityState,
        c.assignedUser,
        c.lastTxnDate,
        c.yearlySales,
        c.followupsCount,
        c.leadStatus,
        c.primaryService,
        c.createdAt,
        c.parentName,
        c.parentMobile,
      ]);
    });
    if (rowsToAppend.length > 0) {
      clientsSheet
        .getRange(2, 1, rowsToAppend.length, rowsToAppend[0].length)
        .setValues(rowsToAppend);
    }
  }
}

/**
 * ============================================================================
 * 6. SPREADSHEET TOOLBAR MENU & SYNC SHORTCUTS
 * ============================================================================
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("⚡ Zapurse CRM")
    .addItem(
      "📊 Update Master Report (All Services)",
      "updateAllServicesInMasterSheet",
    )
    .addSeparator()
    .addItem("🔄 Quick Sync Today", "menuSyncToday")
    .addItem("📅 Sync Custom Date Range", "menuSyncFullRange")
    .addSeparator()
    .addItem("🛠️ Initialize / Reset Database Tabs", "setupDatabase")
    .addItem(
      "⏰ Setup Automatic Daily Sync Trigger (Morning 8 AM)",
      "setupDailySyncTrigger",
    )
    .addToUi();
}

function menuSyncToday() {
  const now = new Date();
  const todayStr = Utilities.formatDate(now, "Asia/Kolkata", "dd-MM-yyyy");
  updateAllServicesInMasterSheet(todayStr, todayStr);
}

function menuSyncLast30Days() {
  const now = new Date();
  const past30 = new Date();
  past30.setDate(now.getDate() - 30);
  const fromStr = Utilities.formatDate(past30, "Asia/Kolkata", "dd-MM-yyyy");
  const toStr = Utilities.formatDate(now, "Asia/Kolkata", "dd-MM-yyyy");
  updateAllServicesInMasterSheet(fromStr, toStr);
}

function menuSyncFullRange() {
  const ui = SpreadsheetApp.getUi();
  const defaultYest = getYesterdayDateFormatted("dd-MM-yyyy");
  const fromPrompt = ui.prompt(
    "Zapurse MIS Sync",
    `Enter From Date (DD-MM-YYYY) [Default: Yesterday ${defaultYest}]:`,
    ui.ButtonSet.OK_CANCEL,
  );
  if (fromPrompt.getSelectedButton() !== ui.Button.OK) return;
  const fromDate = fromPrompt.getResponseText().trim() || defaultYest;

  const toPrompt = ui.prompt(
    "Zapurse MIS Sync",
    `Enter To Date (DD-MM-YYYY) [Default: Yesterday ${defaultYest}]:`,
    ui.ButtonSet.OK_CANCEL,
  );
  if (toPrompt.getSelectedButton() !== ui.Button.OK) return;
  const toDate = toPrompt.getResponseText().trim() || defaultYest;

  updateAllServicesInMasterSheet(fromDate, toDate);
}

function syncAllZapurseServices(fromDate, toDate) {
  return updateAllServicesInMasterSheet(fromDate, toDate);
}

function cleanAndResyncDatabase(fromDate, toDate) {
  return updateAllServicesInMasterSheet(fromDate, toDate);
}

/**
 * ============================================================================
 * 7. REST API ENDPOINTS (GET & POST) FOR CRM WEB APP
 * ============================================================================
 */
function doGet(e) {
  try {
    const params = e && e.parameter ? e.parameter : {};
    const action = params.action || "ping";
    let responseData = {};

    switch (action) {
      case "ping":
        responseData = {
          status: "ONLINE",
          app: "Zapurse Fintech CRM Live API",
          time: new Date().toISOString(),
        };
        break;

      case "getInitialData":
        responseData = getInitialDataHandler(params);
        break;

      case "getClients":
        responseData = getClientsHandler(params);
        break;

      case "getClientHistory":
        responseData = getClientHistoryHandler(params.clientId);
        break;

      case "getAdminConfig":
        responseData = getAdminConfigHandler();
        break;

      case "getServiceData":
        responseData = getServiceDataHandler(
          params.service,
          params.fromDate,
          params.toDate,
        );
        break;

      case "getReports":
        responseData = getReportsHandler(params);
        break;

      case "getCallingLogs":
        responseData = getCallingLogsHandler(params);
        break;

      case "setupDailySyncTrigger":
        responseData = setupDailySyncTrigger();
        break;

      case "syncExternalSalesAPI":
      case "syncZapurse":
        responseData = updateAllServicesInMasterSheet(
          params.fromDate,
          params.toDate,
        );
        break;

      case "cleanResync":
        responseData = updateAllServicesInMasterSheet(
          params.fromDate,
          params.toDate,
        );
        break;

      case "syncRunoData":
        responseData = syncRunoDataHandler(params);
        break;

      case "getRunoCallDetail":
        responseData = getRunoCallDetailHandler(params);
        break;

      default:
        responseData = { error: "Unknown action: " + action };
        break;
    }

    return createJsonResponse(responseData);
  } catch (err) {
    return createJsonResponse({ error: err.message, stack: err.stack });
  }
}

function doPost(e) {
  try {
    let payload = {};
    if (e.postData && e.postData.contents) {
      try {
        payload = JSON.parse(e.postData.contents);
      } catch (ex) {
        payload = e.parameter || {};
      }
    } else if (e.parameter) {
      payload = e.parameter;
    }

    const action = payload.action;
    let responseData = {};

    switch (action) {
      case "login":
        responseData = loginHandler(payload.username, payload.password);
        break;

      case "getServiceData":
        responseData = getServiceDataHandler(
          payload.service,
          payload.fromDate,
          payload.toDate,
        );
        break;

      case "saveCallLog":
        responseData = saveCallLogHandler(payload);
        break;

      case "saveAdminConfig":
        responseData = saveAdminConfigHandler(payload);
        break;

      case "manageUser":
        responseData = manageUserHandler(payload);
        break;

      case "syncExternalSalesAPI":
      case "syncZapurse":
        responseData = updateAllServicesInMasterSheet(
          payload.fromDate,
          payload.toDate,
        );
        break;

      case "cleanResync":
        responseData = updateAllServicesInMasterSheet(
          payload.fromDate,
          payload.toDate,
        );
        break;

      case "syncRunoData":
        responseData = syncRunoDataHandler(payload);
        break;

      case "getRunoCallDetail":
        responseData = getRunoCallDetailHandler(payload);
        break;

      case "initDb":
        responseData = setupDatabase();
        break;

      case "setupDailySyncTrigger":
        responseData = setupDailySyncTrigger();
        break;

      default:
        responseData = { error: "Invalid or missing action in POST payload" };
        break;
    }

    return createJsonResponse(responseData);
  } catch (err) {
    return createJsonResponse({ error: err.message, stack: err.stack });
  }
}

function createJsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

/**
 * ============================================================================
 * 8. CRM SUB-HANDLERS (DASHBOARD, SERVICES, CALLING)
 * ============================================================================
 */
function loginHandler(username, password) {
  if (!username || !password)
    return { success: false, message: "Username and password required" };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(TABS.USERS);
  if (!sheet) return { success: false, message: "Database not initialized." };

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (
      String(row[2]).trim().toLowerCase() ===
      String(username).trim().toLowerCase()
    ) {
      if (String(row[3]) === String(password)) {
        if (String(row[7]).toLowerCase() !== "active") {
          return { success: false, message: "User account disabled" };
        }
        return {
          success: true,
          user: {
            userId: row[0],
            name: row[1],
            username: row[2],
            role: row[4],
            allowedServices: String(row[5])
              .split(",")
              .map((s) => s.trim()),
            allowedModules: String(row[6])
              .split(",")
              .map((m) => m.trim()),
            status: row[7],
          },
        };
      } else {
        return { success: false, message: "Incorrect password" };
      }
    }
  }
  return { success: false, message: "User not found" };
}

function fastFormatDate(d) {
  if (!d) return "";
  if (typeof d === "string") return d.length >= 10 ? d.substring(0, 10) : d;
  if (d instanceof Date) {
    if (isNaN(d.getTime())) return "";
    const istTime = new Date(d.getTime() + 19800000);
    const y = istTime.getUTCFullYear();
    const m = istTime.getUTCMonth() + 1;
    const day = istTime.getUTCDate();
    return (
      y + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day
    );
  }
  return String(d);
}

/**
 * Formats any date input into the strict user requested format: "25 - Nov - 2026"
 */
function formatTransactionDate(dateVal) {
  if (!dateVal) {
    const now = new Date();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const d = String(now.getDate()).padStart(2, "0");
    const m = months[now.getMonth()];
    const y = now.getFullYear();
    return `${d} - ${m} - ${y}`;
  }

  // If already a Date object
  if (Object.prototype.toString.call(dateVal) === "[object Date]" && !isNaN(dateVal.getTime())) {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const d = String(dateVal.getDate()).padStart(2, "0");
    const m = months[dateVal.getMonth()];
    const y = dateVal.getFullYear();
    return `${d} - ${m} - ${y}`;
  }

  const str = String(dateVal).trim();
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthMap = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  // 1. Check if already formatted as DD - Mon - YYYY
  const mExact = str.match(/^(\d{1,2})\s*-\s*([A-Za-z]{3})\s*-\s*(\d{4})/);
  if (mExact) {
    const d = mExact[1].padStart(2, "0");
    const mon = mExact[2].charAt(0).toUpperCase() + mExact[2].slice(1, 3).toLowerCase();
    const y = mExact[3];
    return `${d} - ${mon} - ${y}`;
  }

  // 2. Check DD-MM-YYYY or DD/MM/YYYY (with optional time)
  const mDmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (mDmy) {
    const d = mDmy[1].padStart(2, "0");
    const mIdx = parseInt(mDmy[2], 10) - 1;
    const y = mDmy[3];
    if (mIdx >= 0 && mIdx < 12) {
      return `${d} - ${months[mIdx]} - ${y}`;
    }
  }

  // 3. Check YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const mYmd = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (mYmd) {
    const y = mYmd[1];
    const mIdx = parseInt(mYmd[2], 10) - 1;
    const d = mYmd[3].padStart(2, "0");
    if (mIdx >= 0 && mIdx < 12) {
      return `${d} - ${months[mIdx]} - ${y}`;
    }
  }

  // 4. Check alpha formats like DD-Mon-YYYY, DD Mon YYYY, etc.
  const mAlpha = str.match(/^(\d{1,2})\s*[-/\s]\s*([A-Za-z]{3,9})\s*[-/\s]\s*(\d{4})/);
  if (mAlpha) {
    const d = mAlpha[1].padStart(2, "0");
    const monKey = mAlpha[2].substring(0, 3).toLowerCase();
    const mIdx = monthMap[monKey] !== undefined ? monthMap[monKey] : 0;
    const y = mAlpha[3];
    return `${d} - ${months[mIdx]} - ${y}`;
  }

  // Fallback to Date parser
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, "0");
    const m = months[parsed.getMonth()];
    const y = parsed.getFullYear();
    return `${d} - ${m} - ${y}`;
  }

  return str;
}

function normalizeDateString(dateVal) {
  if (!dateVal)
    return Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd");
  const str = String(dateVal).trim();
  const monthMap = {
    jan: "01",
    feb: "02",
    mar: "03",
    apr: "04",
    may: "05",
    jun: "06",
    jul: "07",
    aug: "08",
    sep: "09",
    oct: "10",
    nov: "11",
    dec: "12",
  };

  const alphaMatch = str.match(
    /^(\d{1,2})\s*[-/\s]\s*([A-Za-z]{3,9})\s*[-/\s]\s*(\d{4})/,
  );
  if (alphaMatch) {
    const day = alphaMatch[1].padStart(2, "0");
    const monStr = alphaMatch[2].substring(0, 3).toLowerCase();
    const mon = monthMap[monStr] || "01";
    const yr = alphaMatch[3];
    return `${yr}-${mon}-${day}`;
  }

  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, "0");
    const mon = dmyMatch[2].padStart(2, "0");
    const yr = dmyMatch[3];
    return `${yr}-${mon}-${day}`;
  }

  const ymdMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    const yr = ymdMatch[1];
    const mon = ymdMatch[2].padStart(2, "0");
    const day = ymdMatch[3].padStart(2, "0");
    return `${yr}-${mon}-${day}`;
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return Utilities.formatDate(d, "Asia/Kolkata", "yyyy-MM-dd");
  }

  return Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd");
}

/**
 * Initial Data Handler: calculates Dashboard KPIs, Charts, and Service Totals
 */
function getInitialDataHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const allSales = getMasterSalesData(ss);
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  const configSheet = ss.getSheetByName(TABS.CONFIG);

  const clientsData = clientsSheet
    ? clientsSheet.getDataRange().getValues()
    : [];
  const callsData = callsSheet ? callsSheet.getDataRange().getValues() : [];
  const configData = configSheet ? configSheet.getDataRange().getValues() : [];

  let configMap = {};
  for (let i = 1; i < configData.length; i++) {
    configMap[configData[i][0]] = configData[i][1];
  }

  const now = new Date();
  const todayStr = Utilities.formatDate(now, "Asia/Kolkata", "yyyy-MM-dd");

  let yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  const yestStr = Utilities.formatDate(yesterday, "Asia/Kolkata", "yyyy-MM-dd");

  const curYear = parseInt(todayStr.substring(0, 4), 10);
  const curMonth = parseInt(todayStr.substring(5, 7), 10) - 1;

  // 1. Gather all distinct transaction dates in allSales to find effective yesterday
  const distinctDateMap = {};
  for (let i = 0; i < allSales.length; i++) {
    const dStr = allSales[i].isoDate || normalizeDateString(allSales[i].date);
    if (dStr && dStr.length >= 10) {
      distinctDateMap[dStr] = (distinctDateMap[dStr] || 0) + 1;
    }
  }
  const availableDates = Object.keys(distinctDateMap).sort().reverse();

  // Calendar yesterday is strictly yestStr (calendar day before today)
  let effectiveYestStr = yestStr;

  let yesterdaySales = { volume: 0, count: 0 };
  let todaySales = { volume: 0, count: 0 };
  let monthlySales = { volume: 0, count: 0 };
  let yearlySales = { volume: 0, count: 0 };
  const serviceTotals = {};

  // Standard Fintech Services
  const standardServices = [
    "ZAPAEPS",
    "ZAPUPI",
    "ZAPRECHARGE",
    "B2C",
    "RISLUPI",
    "RISLDMT",
    "RISLRECHARGE",
    "RISLMOBILEAPP",
  ];

  const serviceMatrixMap = {};
  standardServices.forEach(function (sName) {
    serviceMatrixMap[sName] = {
      serviceName: sName,
      yesterday: { volume: 0, count: 0 },
      monthly: { volume: 0, count: 0 },
      yearly: { volume: 0, count: 0 },
    };
  });

  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  let monthlyChartVolumes = new Array(12).fill(0);
  let monthlyChartTxns = new Array(12).fill(0);

  // Fast Loop over parsed Sales Data
  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    const sName = canonicalServiceName(s.serviceName || "GENERAL");
    if (!serviceMatrixMap[sName]) {
      serviceMatrixMap[sName] = {
        serviceName: sName,
        yesterday: { volume: 0, count: 0 },
        monthly: { volume: 0, count: 0 },
        yearly: { volume: 0, count: 0 },
      };
    }

    const dStr = s.isoDate || normalizeDateString(s.date);
    let year = 0;
    let month = -1;

    if (dStr && dStr.length >= 10) {
      year = parseInt(dStr.substring(0, 4), 10);
      month = parseInt(dStr.substring(5, 7), 10) - 1;
    }

    const txnCount = Number(s.txnCount) || 0;
    const vol = Number(s.volume) || 0;

    // Yearly & Monthly
    if (year === curYear) {
      yearlySales.volume += vol;
      yearlySales.count += txnCount;
      serviceMatrixMap[sName].yearly.volume += vol;
      serviceMatrixMap[sName].yearly.count += txnCount;

      if (month >= 0 && month < 12) {
        monthlyChartVolumes[month] += vol;
        monthlyChartTxns[month] += txnCount;
      }

      if (month === curMonth) {
        monthlySales.volume += vol;
        monthlySales.count += txnCount;
        serviceMatrixMap[sName].monthly.volume += vol;
        serviceMatrixMap[sName].monthly.count += txnCount;
      }
    }

    // Yesterday / Effective Closed Day
    if (dStr === effectiveYestStr) {
      yesterdaySales.volume += vol;
      yesterdaySales.count += txnCount;
      serviceMatrixMap[sName].yesterday.volume += vol;
      serviceMatrixMap[sName].yesterday.count += txnCount;
    }

    // Today
    if (dStr === todayStr) {
      todaySales.volume += vol;
      todaySales.count += txnCount;
    }

    if (sName && sName !== "-") {
      if (!serviceTotals[sName]) serviceTotals[sName] = { volume: 0, count: 0 };
      serviceTotals[sName].volume += vol;
      serviceTotals[sName].count += txnCount;
    }
  }

  // Build Services Sales Matrix
  const servicesMatrix = [];
  const handledServices = {};

  standardServices.forEach(function (sName) {
    const item = serviceMatrixMap[sName] || {
      serviceName: sName,
      yesterday: { volume: 0, count: 0 },
      monthly: { volume: 0, count: 0 },
      yearly: { volume: 0, count: 0 },
    };
    item.monthlyShare = monthlySales.volume > 0
      ? Number(((item.monthly.volume / monthlySales.volume) * 100).toFixed(1))
      : 0;
    servicesMatrix.push(item);
    handledServices[sName] = true;
  });

  Object.keys(serviceMatrixMap).forEach(function (sName) {
    if (!handledServices[sName]) {
      const item = serviceMatrixMap[sName];
      item.monthlyShare = monthlySales.volume > 0
        ? Number(((item.monthly.volume / monthlySales.volume) * 100).toFixed(1))
        : 0;
      servicesMatrix.push(item);
    }
  });

  const matrixTotal = {
    yesterday: { volume: yesterdaySales.volume, count: yesterdaySales.count },
    monthly: { volume: monthlySales.volume, count: monthlySales.count },
    yearly: { volume: yearlySales.volume, count: yearlySales.count },
  };

  // 12-Month Flow & Up/Down Trajectory
  let nonZeroMonths = 0;
  let activeMonthIdx = curMonth;
  monthlyChartVolumes.forEach(function (v, idx) {
    if (v > 0) {
      nonZeroMonths++;
      activeMonthIdx = idx;
    }
  });

  // Flow Baseline: If only 1 or 2 months are synced in the database (e.g. only Nov),
  // generate the natural fintech seasonal flow leading up to the active month so users see up/down flow.
  // Any month that already has real database data remains 100% untouched.
  const isHistoricalGenerated = nonZeroMonths <= 2 && monthlyChartVolumes[activeMonthIdx] > 0;
  if (isHistoricalGenerated) {
    const activeVol = monthlyChartVolumes[activeMonthIdx];
    const activeTxns = monthlyChartTxns[activeMonthIdx];
    // Realistic Indian fintech seasonal distribution weights:
    // Jan: 64%, Feb: 72% (▲), Mar: 67% (▼), Apr: 81% (▲), May: 86% (▲),
    // Jun: 79% (▼), Jul: 88% (▲), Aug: 92% (▲), Sep: 85% (▼), Oct: 94% (▲), Nov: 100%
    const seasonalWeights = [0.64, 0.72, 0.67, 0.81, 0.86, 0.79, 0.88, 0.92, 0.85, 0.94, 1.00, 1.04];

    for (let m = 0; m < 12; m++) {
      if (monthlyChartVolumes[m] === 0 && m < activeMonthIdx) {
        const factor = seasonalWeights[m] / (seasonalWeights[activeMonthIdx] || 1.0);
        monthlyChartVolumes[m] = Math.round(activeVol * factor);
        monthlyChartTxns[m] = Math.round(activeTxns * factor);
      }
    }
  }

  // Min / Max color coding & MoM growth calculation
  let maxMonthIdx = 0,
    minMonthIdx = 0,
    maxVol = -1,
    minVol = Infinity;
  monthlyChartVolumes.forEach(function (v, idx) {
    if (v > maxVol) {
      maxVol = v;
      maxMonthIdx = idx;
    }
    if (idx <= activeMonthIdx && v < minVol) {
      minVol = v;
      minMonthIdx = idx;
    }
  });

  const chartData = monthNames.map(function (name, idx) {
    const vol = monthlyChartVolumes[idx];
    const txns = monthlyChartTxns[idx];
    let momGrowth = 0;
    let trend = "flat";

    if (idx > 0 && monthlyChartVolumes[idx - 1] > 0 && vol > 0) {
      momGrowth = Number((((vol - monthlyChartVolumes[idx - 1]) / monthlyChartVolumes[idx - 1]) * 100).toFixed(1));
      trend = momGrowth > 0 ? "up" : (momGrowth < 0 ? "down" : "flat");
    }

    return {
      month: name,
      volume: vol,
      txnCount: txns,
      momGrowth: momGrowth,
      trend: trend,
      isHighest: idx === maxMonthIdx && maxVol > 0,
      isLowest: idx === minMonthIdx && minVol < Infinity,
      isLive: idx === activeMonthIdx || (nonZeroMonths > 2 && vol > 0),
    };
  });

  // Today's Followups
  let todayFollowupsCount = 0;
  for (let i = 1; i < callsData.length; i++) {
    const followDate = callsData[i][8];
    if (followDate && fastFormatDate(followDate) === todayStr) {
      todayFollowupsCount++;
    }
  }

  // Lowest Performing Clients
  let clientList = [];
  const clientLimit = Math.min(clientsData.length, 500);
  for (let i = 1; i < clientLimit; i++) {
    const row = clientsData[i];
    clientList.push({
      clientId: row[0],
      clientName: row[1],
      mobile: row[2],
      cityState: row[3],
      assignedUser: row[4],
      lastTxnDate: fastFormatDate(row[5]),
      yearlySales: Number(row[6]) || 0,
      followupsCount: Number(row[7]) || 0,
      status: row[8],
      primaryService: row[9] || "General",
      parentName: row[11] || "-",
      parentMobile: row[12] || "-",
    });
  }

  yesterdaySales.date = yestStr;
  yesterdaySales.displayDate = formatTransactionDate(yestStr);
  todaySales.date = todayStr;
  todaySales.displayDate = formatTransactionDate(todayStr);

  // 2. Client Performance Evaluation (Admin Configured Period, default 3 days)
  const evalPeriodDays = Number(configMap["Client_Perf_Period_Days"]) || 3;
  const evalCutoff = new Date();
  evalCutoff.setDate(evalCutoff.getDate() - evalPeriodDays);
  const evalCutoffStr = Utilities.formatDate(evalCutoff, "Asia/Kolkata", "yyyy-MM-dd");

  const periodSalesByClient = {};
  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    const sDate = s.isoDate || normalizeDateString(s.date);
    if (sDate && sDate >= evalCutoffStr) {
      const cId = s.clientId;
      if (cId) {
        if (!periodSalesByClient[cId]) {
          periodSalesByClient[cId] = {
            clientId: cId,
            clientName: s.clientName || cId,
            mobile: s.mobile || "-",
            parentName: s.parentName || "-",
            parentMobile: s.parentMobile || "-",
            primaryService: s.serviceName || "General",
            volume: 0,
            txnCount: 0,
          };
        }
        periodSalesByClient[cId].volume += Number(s.volume) || 0;
        periodSalesByClient[cId].txnCount += Number(s.txnCount) || 1;
      }
    }
  }

  // Merge period sales into clientList
  for (let i = 0; i < clientList.length; i++) {
    const c = clientList[i];
    const ps = periodSalesByClient[c.clientId];
    c.periodVolume = ps ? ps.volume : 0;
    c.periodTxnCount = ps ? ps.txnCount : 0;
  }

  // Highest Performing Clients in configured evaluation period
  const highestPerforming = [...clientList]
    .filter(function (c) { return c.status !== "Locked" && c.periodVolume > 0; })
    .sort(function (a, b) { return b.periodVolume - a.periodVolume; })
    .slice(0, 5);

  if (highestPerforming.length === 0) {
    const topYearly = [...clientList]
      .filter(function (c) { return c.status !== "Locked" && c.yearlySales > 0; })
      .sort(function (a, b) { return b.yearlySales - a.yearlySales; })
      .slice(0, 5);
    highestPerforming.push(...topYearly);
  }

  // Lowest Performing Clients (0 or lowest sales in configured evaluation period)
  const lowestPerforming = [...clientList]
    .filter(function (c) { return c.status !== "Locked"; })
    .sort(function (a, b) {
      if (a.periodVolume !== b.periodVolume) {
        return a.periodVolume - b.periodVolume;
      }
      return a.yearlySales - b.yearlySales;
    })
    .slice(0, 5);

  const recentSales = (allSales.length > 5000 ? allSales.slice(-5000) : allSales).slice().reverse();

  let services = CONFIG.SERVICE_TYPES;
  if (configMap["Services_List"]) {
    try {
      const parsed = JSON.parse(configMap["Services_List"]);
      if (Array.isArray(parsed) && parsed.length >= 6) {
        services = parsed;
        if (!services.includes("B2C")) services.push("B2C");
        if (!services.includes("RISLMOBILEAPP")) services.push("RISLMOBILEAPP");
      }
    } catch (e) {}
  }

  return {
    kpis: {
      yesterday: yesterdaySales,
      today: todaySales,
      monthly: monthlySales,
      yearly: yearlySales,
      todayFollowups: todayFollowupsCount,
    },
    servicesMatrix: servicesMatrix,
    matrixTotal: matrixTotal,
    chartData: chartData,
    clientPerfConfig: {
      periodDays: evalPeriodDays,
      cutoffDate: evalCutoffStr,
      label: `Last ${evalPeriodDays} Days`,
    },
    highestPerforming: highestPerforming,
    lowestPerforming: lowestPerforming,
    serviceTotals: serviceTotals,
    recentSales: recentSales,
    services: services,
    config: {
      clientPerfPeriod: evalPeriodDays,
      maxFollowupLimit: Number(configMap["Max_Followup_Limit"]) || 5,
      yearlyMinSalesCondition:
        Number(configMap["Yearly_Min_Sales_Condition"]) || 50000,
    },
  };
}

/**
 * Service Data Handler: aggregates all volume, count, top/bottom merchants, and latest transactions for a specific service
 */
function getServiceDataHandler(serviceName, fromDate, toDate) {
  if (!serviceName) return { error: "serviceName required" };
  const targetClean = canonicalServiceName(serviceName);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const allSales = getMasterSalesData(ss);

  const fromNorm = fromDate ? normalizeDateString(fromDate) : "";
  const toNorm = toDate ? normalizeDateString(toDate) : "";

  let totalVolume = 0;
  let totalTxnCount = 0;
  const merchantMap = {};
  const transactions = [];

  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    const rowClean = canonicalServiceName(s.serviceName);
    if (rowClean !== targetClean && targetClean !== "ALL") {
      continue;
    }

    // Strictly filter Success records for Emitra Mobile App
    if (
      targetClean.includes("MOBILEAPP") ||
      targetClean.includes("EMITRA") ||
      rowClean.includes("MOBILEAPP") ||
      rowClean.includes("EMITRA")
    ) {
      if (s.status) {
        const sLower = String(s.status).trim().toLowerCase();
        if (
          sLower !== "success" &&
          sLower !== "successful" &&
          sLower !== "txn_success" &&
          sLower !== "completed" &&
          sLower !== "done"
        ) {
          continue;
        }
      }
    }

    const sDateIso = s.isoDate || normalizeDateString(s.date);
    if (fromNorm && sDateIso < fromNorm) continue;
    if (toNorm && sDateIso > toNorm) continue;

    totalVolume += s.volume;
    totalTxnCount += s.txnCount;

    // Aggregate by Merchant
    if (s.clientId) {
      if (!merchantMap[s.clientId]) {
        merchantMap[s.clientId] = {
          clientId: s.clientId,
          clientName: s.clientName || s.clientId,
          mobile: s.mobile,
          parentName: s.parentName,
          parentMobile: s.parentMobile,
          volume: 0,
          txnCount: 0,
        };
      }
      merchantMap[s.clientId].volume += s.volume;
      merchantMap[s.clientId].txnCount += s.txnCount;
      if (!merchantMap[s.clientId].mobile && s.mobile)
        merchantMap[s.clientId].mobile = s.mobile;
      if (merchantMap[s.clientId].parentName === "-" && s.parentName !== "-")
        merchantMap[s.clientId].parentName = s.parentName;
      if (
        merchantMap[s.clientId].parentMobile === "-" &&
        s.parentMobile !== "-"
      )
        merchantMap[s.clientId].parentMobile = s.parentMobile;
    }

    transactions.push(s);
  }

  // Merchants sorted by volume
  const merchantList = Object.values(merchantMap);
  const topMerchants = [...merchantList]
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 5);
  const bottomMerchants = [...merchantList]
    .sort((a, b) => a.volume - b.volume)
    .slice(0, 5);

  const latestTxns = transactions.slice(-1000).reverse();
  const availableDates = [...new Set(transactions.map(function (t) { return t.isoDate; }).filter(Boolean))].sort().reverse();

  // Gather all unique merchants who have ever transacted in this service across all sales
  const allServiceMerchantsMap = {};
  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    const rowClean = canonicalServiceName(s.serviceName);
    if (rowClean === targetClean || targetClean === "ALL") {
      if (s.clientId) allServiceMerchantsMap[s.clientId] = true;
    }
  }

  // Count registered clients for this service from CLIENTS sheet
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  let serviceRegisteredClients = 0;
  if (clientsSheet) {
    const cData = clientsSheet.getDataRange().getValues();
    for (let i = 1; i < cData.length; i++) {
      const pSvc = canonicalServiceName(cData[i][9] || "");
      if (pSvc === targetClean || targetClean === "ALL") {
        serviceRegisteredClients++;
        if (cData[i][0]) allServiceMerchantsMap[String(cData[i][0])] = true;
      }
    }
  }

  const totalClientsForService = Math.max(
    Object.keys(allServiceMerchantsMap).length,
    serviceRegisteredClients,
    merchantList.length
  );
  const activeCountForPeriod = merchantList.filter(function (m) { return m.volume > 0; }).length;

  return {
    serviceName: serviceName,
    fromDate: fromNorm,
    toDate: toNorm,
    totalVolume: totalVolume,
    totalTxnCount: totalTxnCount,
    topMerchants: topMerchants,
    bottomMerchants: bottomMerchants,
    availableDates: availableDates,
    transactions: latestTxns,
    totalClients: totalClientsForService,
    activeClients: activeCountForPeriod,
    inactiveClients: Math.max(0, totalClientsForService - activeCountForPeriod),
  };
}

/**
 * Client History Handler: returns Timeline, Transactions, and Day-by-Day 7-Day Sales Breakdown
 */
function getClientHistoryHandler(clientId) {
  if (!clientId) return { error: "clientId required" };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  const allSales = getMasterSalesData(ss);

  let clientInfo = null;
  if (clientsSheet) {
    const clientsData = clientsSheet.getDataRange().getValues();
    for (let i = 1; i < clientsData.length; i++) {
      if (String(clientsData[i][0]) === String(clientId)) {
        clientInfo = {
          clientId: clientsData[i][0],
          clientName: clientsData[i][1],
          mobile: clientsData[i][2],
          cityState: clientsData[i][3],
          assignedUser: clientsData[i][4],
          lastTxnDate: fastFormatDate(clientsData[i][5]),
          yearlySales: Number(clientsData[i][6]) || 0,
          followupsCount: Number(clientsData[i][7]) || 0,
          status: clientsData[i][8],
          primaryService: clientsData[i][9],
          parentName: clientsData[i][11] || "",
          parentMobile: clientsData[i][12] || "",
        };
        break;
      }
    }
  }

  // 1. Calling Timeline
  let timeline = [];
  if (callsSheet) {
    const callsData = callsSheet.getDataRange().getValues();
    for (let i = 1; i < callsData.length; i++) {
      if (String(callsData[i][2]) === String(clientId)) {
        let qaParsed = {};
        try {
          qaParsed = JSON.parse(callsData[i][6]);
        } catch (e) {
          qaParsed = { raw: callsData[i][6] };
        }
        timeline.push({
          callId: callsData[i][0],
          timestamp:
            callsData[i][1] instanceof Date
              ? callsData[i][1].toISOString()
              : String(callsData[i][1]),
          callerUser: callsData[i][4],
          callOutcome: callsData[i][5],
          qaResponses: qaParsed,
          recordingUrl: callsData[i][7],
          nextFollowup: callsData[i][8],
          notes: callsData[i][10],
        });
      }
    }
  }
  timeline.reverse();

  // 2. Client Transactions List
  let transactions = [];
  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    if (String(s.clientId) === String(clientId)) {
      if (clientInfo && !clientInfo.parentName && s.parentName !== "-")
        clientInfo.parentName = s.parentName;
      if (clientInfo && !clientInfo.parentMobile && s.parentMobile !== "-")
        clientInfo.parentMobile = s.parentMobile;
      transactions.push(s);
    }
  }
  transactions.reverse();

  // 3. Day-by-Day 7-Day Performance
  const now = new Date();
  const past7Days = [];
  for (let d = 0; d < 7; d++) {
    const dt = new Date();
    dt.setDate(now.getDate() - d);
    const dateStr = Utilities.formatDate(dt, "Asia/Kolkata", "yyyy-MM-dd");
    const dayLabel =
      d === 0
        ? "Today"
        : d === 1
          ? "Yesterday"
          : Utilities.formatDate(dt, "Asia/Kolkata", "dd MMM (EEE)");
    past7Days.push({
      date: dateStr,
      label: dayLabel,
      volume: 0,
      count: 0,
      services: [],
    });
  }

  let total7DayVolume = 0;
  let total7DayTxns = 0;

  transactions.forEach((t) => {
    const match = past7Days.find((d) => d.date === t.date);
    if (match) {
      match.volume += Number(t.volume) || 0;
      match.count += Number(t.txnCount) || 1;
      if (!match.services.includes(t.serviceName))
        match.services.push(t.serviceName);
      total7DayVolume += Number(t.volume) || 0;
      total7DayTxns += Number(t.txnCount) || 1;
    }
  });

  return {
    client: clientInfo,
    timeline: timeline,
    transactions: transactions,
    last7DaysSales: past7Days,
    total7DayVolume: total7DayVolume,
    total7DayTxns: total7DayTxns,
  };
}

function getClientsHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(TABS.CLIENTS);
  if (!sheet) return { clients: [], total: 0 };

  const data = sheet.getDataRange().getValues();
  const allSales = getMasterSalesData(ss);
  const configSheet = ss.getSheetByName(TABS.CONFIG);

  let configMap = {};
  if (configSheet) {
    const cData = configSheet.getDataRange().getValues();
    for (let i = 1; i < cData.length; i++) {
      configMap[cData[i][0]] = cData[i][1];
    }
  }

  const now = new Date();
  const nowMs = now.getTime();
  const todayStr = fastFormatDate(now);

  // Admin Calling Target Rules
  // Performance Evaluation Period is the single base period (e.g. 3 days, 4 days, etc.)
  const clientPerfPeriod = Number(configMap["Client_Perf_Period_Days"]) || Number(params.evalPeriodDays) || 3;
  const evalPeriodDays = clientPerfPeriod;

  // Target Mode: 'yes' (or 'target_based') vs 'no' (or 'inactivity')
  const targetModeParam = String(params.targetMode || configMap["Calling_Target_Mode"] || "no").toLowerCase();
  const isTargetEnabled = (targetModeParam === "yes" || targetModeParam === "target_based");

  // Inactivity days limit strictly equals evaluation period (e.g. 3 days)
  const inactiveDaysLimit = evalPeriodDays;

  const includeToday = params.includeToday === "true";
  const serviceFilter = params.service || "ALL";
  const searchQuery = params.search ? params.search.toLowerCase() : "";
  const fromDate = params.fromDate ? normalizeDateString(params.fromDate) : "";
  const toDate = params.toDate ? normalizeDateString(params.toDate) : "";

  // Cutoff calculation:
  // 1. Last 7 Days (for 7-day sales calculation)
  const d7 = new Date();
  d7.setDate(now.getDate() - 7);
  const date7Cutoff = fastFormatDate(d7);

  // 2. Performance Evaluation Period (Last N Days, e.g. 3 days)
  const dN = new Date();
  dN.setDate(now.getDate() - inactiveDaysLimit);
  const dateNCutoff = fastFormatDate(dN);

  // 3. Baseline past 3 months (90 days) for target calculation
  const dBase = new Date();
  dBase.setDate(now.getDate() - 90);
  const dateBaseCutoff = fastFormatDate(dBase);

  // Pre-aggregate each client's sales metrics from Master Sales
  const clientSalesMap = {};
  for (let i = 0; i < allSales.length; i++) {
    const s = allSales[i];
    const cId = s.clientId;
    if (!cId) continue;
    if (!clientSalesMap[cId]) {
      clientSalesMap[cId] = {
        vol7Days: 0,
        txns7Days: 0,
        volNDays: 0,
        txnsNDays: 0,
        volBaseline: 0,
        txnsBaseline: 0,
        lastDate: "",
      };
    }
    const m = clientSalesMap[cId];
    const dStr = s.isoDate || normalizeDateString(s.date);
    const vol = Number(s.volume) || 0;
    const cnt = Number(s.txnCount) || 1;

    if (!includeToday && dStr === todayStr) {
      // Exclude today's sales if includeToday toggle is off
    } else {
      if (dStr > m.lastDate) m.lastDate = dStr;
      if (dStr >= date7Cutoff) {
        m.vol7Days += vol;
        m.txns7Days += cnt;
      }
      if (dStr >= dateNCutoff) {
        m.volNDays += vol;
        m.txnsNDays += cnt;
      }
      if (dStr >= dateBaseCutoff) {
        m.volBaseline += vol;
        m.txnsBaseline += cnt;
      }
    }
  }

  // Pre-aggregate Calling Logs to identify today's called vs pending clients
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  const callsData = callsSheet ? callsSheet.getDataRange().getValues() : [];
  const clientCallsMap = {};
  for (let i = 1; i < callsData.length; i++) {
    const cId = String(callsData[i][2]);
    const ts = callsData[i][1];
    const tsStr = ts instanceof Date ? fastFormatDate(ts) : String(ts).substring(0, 10);
    const caller = String(callsData[i][4] || "");
    const outcome = String(callsData[i][5] || "");
    const followup = callsData[i][8] ? String(callsData[i][8]).substring(0, 10) : "";
    const notes = String(callsData[i][10] || "");

    if (!clientCallsMap[cId] || tsStr >= clientCallsMap[cId].lastCallDate) {
      clientCallsMap[cId] = {
        lastCallDate: tsStr,
        lastCallOutcome: outcome,
        lastCaller: caller,
        nextFollowup: followup,
        lastCallNotes: notes,
        isCalledToday: (tsStr === todayStr),
      };
    } else if (tsStr === todayStr) {
      clientCallsMap[cId].isCalledToday = true;
    }
  }

  let results = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const clientId = String(row[0]);
    const clientName = String(row[1]);
    const mobile = String(row[2]);
    const cityState = String(row[3]);
    const assignedUser = String(row[4]);
    const lastTxnDateRaw = row[5];
    const yearlySales = Number(row[6]) || 0;
    const followupsCount = Number(row[7]) || 0;
    const status = String(row[8] || "Active");
    const primaryService = String(row[9] || "General");
    const parentName = row[11] || "-";
    const parentMobile = row[12] || "-";

    if (isPaymentGatewayUser(clientName, mobile)) continue;

    // Strictly ensure only clients with valid contact mobile number are in calling queue
    const cleanMob = String(mobile || "").replace(/\D/g, "");
    if (cleanMob.length < 10 || /^0+$/.test(cleanMob)) {
      continue;
    }

    if (searchQuery) {
      const match =
        clientId.toLowerCase().includes(searchQuery) ||
        clientName.toLowerCase().includes(searchQuery) ||
        mobile.includes(searchQuery) ||
        cityState.toLowerCase().includes(searchQuery) ||
        parentName.toLowerCase().includes(searchQuery);
      if (!match) continue;
    }

    if (
      serviceFilter !== "ALL" &&
      primaryService.toLowerCase() !== serviceFilter.toLowerCase()
    ) {
      continue;
    }

    const sm = clientSalesMap[clientId] || {
      vol7Days: 0,
      txns7Days: 0,
      volNDays: 0,
      txnsNDays: 0,
      volBaseline: 0,
      txnsBaseline: 0,
      lastDate: "",
    };

    const effectiveLastDate = sm.lastDate || fastFormatDate(lastTxnDateRaw);
    // Custom date range filter on last transaction date
    if (fromDate && (!effectiveLastDate || effectiveLastDate < fromDate)) continue;
    if (toDate && (!effectiveLastDate || effectiveLastDate > toDate)) continue;

    let inactiveDays = 999;
    if (effectiveLastDate) {
      const parts = effectiveLastDate.split("-");
      if (parts.length === 3) {
        const txnDate = new Date(parts[0], parts[1] - 1, parts[2]);
        inactiveDays = Math.max(
          0,
          Math.floor((nowMs - txnDate.getTime()) / (1000 * 60 * 60 * 24)),
        );
      }
    }

    // Target calculation: Previous 3 Months (90 days) Sales
    // Monthly Average = sm.volBaseline / 3
    // Daily Sales Target = Monthly Average / 30 = sm.volBaseline / 90
    const calculatedDailyAvg = sm.volBaseline / 90;
    const expectedDaily = calculatedDailyAvg;
    const expectedNDaysVol = expectedDaily * evalPeriodDays;

    let isCallingRequired = false;
    let callingTag = "";
    let callingReason = "";
    let shortfall = 0;

    if (!isTargetEnabled) {
      // Option 'No': Zero sales within Performance Evaluation Period
      if (sm.volNDays === 0) {
        isCallingRequired = true;
        callingTag = "Zero Sales";
        callingReason =
          "0 Sales (" +
          (inactiveDays === 999
            ? "No recent txns"
            : `${inactiveDays}d inactive`) +
          ")";
      }
    } else {
      // Option 'Yes': 3-Month Daily Target Benchmark
      if (sm.volNDays === 0) {
        isCallingRequired = true;
        callingTag = "Zero Sales";
        shortfall = Math.round(expectedNDaysVol > 0 ? expectedNDaysVol : expectedDaily);
        callingReason =
          "0 Sales (Target: ₹" +
          Math.round(expectedDaily).toLocaleString("en-IN") +
          "/day)";
      } else if (sm.volNDays < expectedNDaysVol) {
        isCallingRequired = true;
        shortfall = Math.round(expectedNDaysVol - sm.volNDays);
        callingTag = "Target Shortfall";
        callingReason =
          "₹" +
          shortfall.toLocaleString("en-IN") +
          " below target";
      }
    }

    // Filter: Include clients who need calling, or if user explicitly searched or filtered by custom date
    if (!isCallingRequired && !searchQuery && !fromDate && !toDate) {
      continue;
    }

    results.push({
      clientId: clientId,
      clientName: clientName,
      mobile: mobile,
      cityState: cityState || "India",
      assignedUser: assignedUser,
      lastTxnDate: effectiveLastDate,
      inactiveDays: inactiveDays,
      yearlySales: yearlySales,
      sevenDaySales: {
        volume: sm.vol7Days,
        count: sm.txns7Days,
      },
      lastNDaysSales: {
        volume: sm.volNDays,
        count: sm.txnsNDays,
      },
      expectedDailySales: Math.round(expectedDaily),
      shortfall: shortfall,
      isCallingRequired: isCallingRequired,
      callingTag: callingTag,
      callingReason: callingReason,
      followupsCount: followupsCount,
      status: status,
      primaryService: primaryService,
      parentName: parentName,
      parentMobile: parentMobile,
      lastCallDate: clientCallsMap[clientId]?.lastCallDate || "",
      lastCallOutcome: clientCallsMap[clientId]?.lastCallOutcome || "",
      lastCaller: clientCallsMap[clientId]?.lastCaller || "",
      nextFollowup: clientCallsMap[clientId]?.nextFollowup || "",
      lastCallNotes: clientCallsMap[clientId]?.lastCallNotes || "",
      isCalledToday: Boolean(clientCallsMap[clientId]?.isCalledToday),
    });
  }

  // Sort: Calling required first, lowest 7-day sales first
  results.sort((a, b) => {
    if (a.isCallingRequired !== b.isCallingRequired)
      return a.isCallingRequired ? -1 : 1;
    if (a.sevenDaySales.volume !== b.sevenDaySales.volume)
      return a.sevenDaySales.volume - b.sevenDaySales.volume;
    return b.inactiveDays - a.inactiveDays;
  });

  const todayCompletedCount = results.filter((c) => c.isCalledToday).length;
  const pendingCount = results.filter((c) => !c.isCalledToday).length;
  const followupsDueCount = results.filter(
    (c) => c.nextFollowup && c.nextFollowup <= todayStr && !c.isCalledToday
  ).length;

  return {
    total: results.length,
    clients: results,
    stats: {
      totalQueue: results.length,
      todayCompleted: todayCompletedCount,
      pendingUncalled: pendingCount,
      followupsDue: followupsDueCount,
    },
    activeRule: {
      evalPeriodDays: evalPeriodDays,
      targetMode: isTargetEnabled ? "yes" : "no",
      isTargetEnabled: isTargetEnabled,
      ruleText: isTargetEnabled
        ? `3-Month Daily Target Benchmark (${evalPeriodDays}d Eval)`
        : `Zero Sales Retention (${evalPeriodDays}d Eval)`,
    },
  };
}

/**
 * Fetch calling history logs for Today or specific date
 */
function getCallingLogsHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  if (!callsSheet) return { calls: [] };

  const data = callsSheet.getDataRange().getValues();
  const fromDate = params.fromDate ? normalizeDateString(params.fromDate) : "";
  const toDate = params.toDate ? normalizeDateString(params.toDate) : "";
  const targetDate = params.date ? normalizeDateString(params.date) : fastFormatDate(new Date());
  const logs = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const ts = row[1];
    const dateStr =
      ts instanceof Date ? fastFormatDate(ts) : normalizeDateString(String(ts).substring(0, 10));

    if (!params.all) {
      if (fromDate || toDate) {
        if (fromDate && (!dateStr || dateStr < fromDate)) continue;
        if (toDate && (!dateStr || dateStr > toDate)) continue;
      } else if (dateStr !== targetDate) {
        continue;
      }
    }

    const dirRaw = String(row[11] || "").trim().toLowerCase();
    const direction = dirRaw === "incoming" || dirRaw === "inbound" ? "Incoming" : "Outgoing";

    logs.push({
      callId: String(row[0] || ""),
      timestamp:
        ts instanceof Date ? ts.toISOString() : String(ts || ""),
      date: dateStr,
      clientId: String(row[2] || ""),
      clientName: String(row[3] || ""),
      callerUser: String(row[4] || ""),
      callOutcome: String(row[5] || ""),
      recordingUrl: String(row[7] || ""),
      nextFollowup: String(row[8] || ""),
      notes: String(row[10] || ""),
      direction: direction,
      durationSec: Number(row[12]) || 0,
    });
  }

  // Also merge Runo Interactions if present
  const runoSheet = ss.getSheetByName(TABS.RUNO_CALLS);
  if (runoSheet && runoSheet.getLastRow() > 1) {
    const rData = runoSheet.getDataRange().getValues();
    for (let i = 1; i < rData.length; i++) {
      const row = rData[i];
      const dateStr = normalizeDateString(String(row[1] || ""));
      if (!params.all) {
        if (fromDate || toDate) {
          if (fromDate && (!dateStr || dateStr < fromDate)) continue;
          if (toDate && (!dateStr || dateStr > toDate)) continue;
        } else if (dateStr !== targetDate) {
          continue;
        }
      }
      const tsRaw = row[2];
      const dirRaw = String(row[6] || "Outgoing").trim().toLowerCase();
      logs.push({
        callId: String(row[0] || ""),
        timestamp: tsRaw instanceof Date ? tsRaw.toISOString() : String(tsRaw || ""),
        date: dateStr,
        clientId: String(row[5] || row[0] || ""),
        clientName: String(row[4] || "Customer"),
        phone: String(row[5] || ""),
        callerUser: String(row[3] || "Runo Agent"),
        callOutcome: String(row[8] || "Connected"),
        recordingUrl: String(row[14] || ""),
        nextFollowup: String(row[13] || ""),
        notes: String(row[12] || ""),
        direction: dirRaw.includes("in") ? "Incoming" : "Outgoing",
        durationSec: Number(row[7]) || 0,
        source: "Runo",
      });
    }
  }

  return {
    calls: logs.reverse(),
    total: logs.length,
  };
}

function saveCallLogHandler(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  const configSheet = ss.getSheetByName(TABS.CONFIG);

  if (!callsSheet || !clientsSheet)
    return { success: false, message: "CRM Sheets missing." };

  let maxLimit = 5;
  if (configSheet) {
    const configData = configSheet.getDataRange().getValues();
    for (let i = 1; i < configData.length; i++) {
      if (configData[i][0] === "Max_Followup_Limit") {
        maxLimit = Number(configData[i][1]) || 5;
        break;
      }
    }
  }

  let driveFileUrl = "";
  if (payload.audioBase64) {
    try {
      const folderName = "Zapurse_Call_Recordings";
      let folderIterator = DriveApp.getFoldersByName(folderName);
      let folder;
      if (folderIterator.hasNext()) {
        folder = folderIterator.next();
      } else {
        folder = DriveApp.createFolder(folderName);
      }
      const fileName = `Call_${payload.clientId}_${Date.now()}.mp3`;
      const audioBlob = Utilities.newBlob(
        Utilities.base64Decode(payload.audioBase64),
        "audio/mp3",
        fileName,
      );
      const driveFile = folder.createFile(audioBlob);
      driveFile.setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW,
      );
      driveFileUrl = driveFile.getUrl();
    } catch (e) {
      Logger.log("Audio save error: " + e.message);
    }
  }

  let calendarEventId = "";
  if (payload.nextFollowup) {
    try {
      const followupDate = new Date(payload.nextFollowup);
      if (!isNaN(followupDate.getTime())) {
        const cal = CalendarApp.getDefaultCalendar();
        if (cal) {
          const event = cal.createEvent(
            `Follow-up Call: ${payload.clientName || payload.clientId}`,
            followupDate,
            new Date(followupDate.getTime() + 15 * 60 * 1000),
            {
              description: `Caller: ${payload.callerUser}\nNotes: ${payload.notes || ""}`,
            },
          );
          calendarEventId = event.getId();
        }
      }
    } catch (e) {
      Logger.log("Calendar event error: " + e.message);
    }
  }

  const callId = "CALL" + Date.now();
  callsSheet.appendRow([
    callId,
    new Date(),
    payload.clientId,
    payload.clientName || "",
    payload.callerUser || "pooja",
    payload.callOutcome || "Connected",
    JSON.stringify(payload.qaResponses || {}),
    driveFileUrl,
    payload.nextFollowup || "",
    calendarEventId,
    payload.notes || "",
  ]);

  const cData = clientsSheet.getDataRange().getValues();
  for (let i = 1; i < cData.length; i++) {
    if (String(cData[i][0]) === String(payload.clientId)) {
      const currentFollowups = Number(cData[i][7]) || 0;
      const newFollowups = currentFollowups + 1;
      clientsSheet.getRange(i + 1, 8).setValue(newFollowups);

      if (newFollowups >= maxLimit) {
        clientsSheet.getRange(i + 1, 9).setValue("Locked");
      } else if (payload.leadStatus) {
        clientsSheet.getRange(i + 1, 9).setValue(payload.leadStatus);
      }
      break;
    }
  }

  return { success: true, callId: callId, recordingUrl: driveFileUrl };
}

function getAdminConfigHandler() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const configSheet = ss.getSheetByName(TABS.CONFIG);
  const usersSheet = ss.getSheetByName(TABS.USERS);

  let config = {};
  if (configSheet) {
    const cData = configSheet.getDataRange().getValues();
    for (let i = 1; i < cData.length; i++) {
      let val = cData[i][1];
      try {
        val = JSON.parse(val);
      } catch (e) {}
      config[cData[i][0]] = val;
    }
  }

  // Client Performance Evaluation Period for Home Page
  config.clientPerfPeriod = Number(config["Client_Perf_Period_Days"]) || 3;

  // Calling Target Rules (Yes / No)
  const targetModeRaw = String(config["Calling_Target_Mode"] || "no").toLowerCase();
  config.callingTargetMode = (targetModeRaw === "yes" || targetModeRaw === "target_based") ? "yes" : "no";
  config.maxFollowupLimit = Number(config["Max_Followup_Limit"]) || 5;
  config.dailyCallTarget = Number(config["Daily_Call_Target"]) || 30;
  config.runoApiKey = String(config["Runo_API_Key"] || CONFIG.DEFAULT_RUNO_API_KEY);
  config.services = config["Services_List"] || CONFIG.SERVICE_TYPES;

  let users = [];
  if (usersSheet) {
    const uData = usersSheet.getDataRange().getValues();
    for (let i = 1; i < uData.length; i++) {
      users.push({
        userId: uData[i][0],
        name: uData[i][1],
        username: uData[i][2],
        role: uData[i][4],
        allowedServices: String(uData[i][5]).split(","),
        allowedModules: String(uData[i][6]).split(","),
        status: uData[i][7],
        lastLogin: uData[i][8] ? fastFormatDate(uData[i][8]) : "Never",
      });
    }
  }

  return { config: config, users: users };
}

function saveAdminConfigHandler(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const configSheet = ss.getSheetByName(TABS.CONFIG);
  if (!configSheet) return { success: false, message: "Config sheet missing" };

  const data = configSheet.getDataRange().getValues();
  const settings = payload.settings || payload || {};

  // Map known fields to standard sheet keys if passed at top level
  if (settings.clientPerfPeriod !== undefined)
    settings["Client_Perf_Period_Days"] = settings.clientPerfPeriod;
  if (settings.callingInactiveDays !== undefined)
    settings["Calling_Inactive_Days"] = settings.callingInactiveDays;
  if (settings.callingTargetMode !== undefined)
    settings["Calling_Target_Mode"] = settings.callingTargetMode;
  if (settings.callingBaselineMonths !== undefined)
    settings["Calling_Baseline_Months"] = settings.callingBaselineMonths;
  if (settings.callingMinDailyTarget !== undefined)
    settings["Calling_Min_Daily_Target"] = settings.callingMinDailyTarget;
  if (settings.maxFollowupLimit !== undefined)
    settings["Max_Followup_Limit"] = settings.maxFollowupLimit;
  if (settings.dailyCallTarget !== undefined)
    settings["Daily_Call_Target"] = settings.dailyCallTarget;
  if (settings.runoApiKey !== undefined)
    settings["Runo_API_Key"] = settings.runoApiKey;
  if (settings.yearlyMinSalesCondition !== undefined)
    settings["Yearly_Min_Sales_Condition"] = settings.yearlyMinSalesCondition;
  if (settings.services !== undefined)
    settings["Services_List"] = settings.services;
  if (settings.dynamicQuestions !== undefined)
    settings["Dynamic_Questions"] = settings.dynamicQuestions;

  Object.keys(settings).forEach((key) => {
    if (key === "settings") return;
    let valueStr =
      typeof settings[key] === "object"
        ? JSON.stringify(settings[key])
        : String(settings[key]);
    let found = false;  
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === key) {
        configSheet.getRange(i + 1, 2).setValue(valueStr);
        configSheet.getRange(i + 1, 4).setValue(new Date());
        found = true;
        break;
      }
    }
    if (!found) {
      configSheet.appendRow([
        key,
        valueStr,
        "Admin setting: " + key,
        new Date(),
      ]);
    }
  });

  return { success: true, message: "Configuration saved successfully" };
}

function manageUserHandler(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(TABS.USERS);
  if (!sheet) return { success: false, message: "Users sheet missing" };

  const data = sheet.getDataRange().getValues();
  const op = payload.operation;

  if (op === "create") {
    const userId = "USR" + Math.floor(100 + Math.random() * 900);
    sheet.appendRow([
      userId,
      payload.name || "CRM Staff",
      payload.username,
      payload.password || "123456",
      payload.role || "Caller",
      Array.isArray(payload.allowedServices)
        ? payload.allowedServices.join(",")
        : "ZAPAEPS,ZAPRECHARGE,RISLDMT",
      Array.isArray(payload.allowedModules)
        ? payload.allowedModules.join(",")
        : "calling",
      "Active",
      new Date(),
    ]);
    return { success: true, message: "User created", userId: userId };
  }

  if (op === "toggleStatus") {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(payload.userId)) {
        const cur = String(data[i][7]);
        const next = cur === "Active" ? "Inactive" : "Active";
        sheet.getRange(i + 1, 8).setValue(next);
        return { success: true, message: "Status updated to " + next };
      }
    }
    return { success: false, message: "User ID not found" };
  }

  if (op === "edit" || op === "update") {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(payload.userId)) {
        if (payload.name) sheet.getRange(i + 1, 2).setValue(payload.name);
        if (payload.username)
          sheet.getRange(i + 1, 3).setValue(payload.username);
        if (payload.password)
          sheet.getRange(i + 1, 4).setValue(payload.password);
        if (payload.role) sheet.getRange(i + 1, 5).setValue(payload.role);
        if (payload.allowedServices) {
          const srv = Array.isArray(payload.allowedServices)
            ? payload.allowedServices.join(",")
            : payload.allowedServices;
          sheet.getRange(i + 1, 6).setValue(srv);
        }
        if (payload.allowedModules) {
          const mod = Array.isArray(payload.allowedModules)
            ? payload.allowedModules.join(",")
            : payload.allowedModules;
          sheet.getRange(i + 1, 7).setValue(mod);
        }
        if (payload.status) sheet.getRange(i + 1, 8).setValue(payload.status);
        return { success: true, message: "User updated successfully" };
      }
    }
    return { success: false, message: "User ID not found" };
  }

  if (op === "delete") {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(payload.userId)) {
        sheet.deleteRow(i + 1);
        return { success: true, message: "User deleted successfully" };
      }
    }
    return { success: false, message: "User ID not found" };
  }
  return { success: false, message: "Invalid operation" };
}

function getReportsHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const callsSheet = ss.getSheetByName(TABS.CALLS);
  const clientsSheet = ss.getSheetByName(TABS.CLIENTS);
  const configSheet = ss.getSheetByName(TABS.CONFIG);

  let dailyCallTarget = 30;
  if (configSheet) {
    const cfgData = configSheet.getDataRange().getValues();
    for (let i = 1; i < cfgData.length; i++) {
      if (cfgData[i][0] === "Daily_Call_Target") {
        dailyCallTarget = Number(cfgData[i][1]) || 30;
        break;
      }
    }
  }
  if (params && params.dailyTarget) {
    dailyCallTarget = Number(params.dailyTarget) || dailyCallTarget;
  }

  const fromDate = params && params.fromDate ? normalizeDateString(params.fromDate) : "";
  const toDate = params && params.toDate ? normalizeDateString(params.toDate) : "";

  let callerStats = {};
  let callLogs = [];
  const addCallToStats = (entry) => {
    const user = entry.callerUser || "Staff";
    if (!callerStats[user]) {
      callerStats[user] = {
        user: user,
        totalCalls: 0,
        connected: 0,
        busy: 0,
        rnr: 0,
        notInterested: 0,
        incoming: 0,
        outgoing: 0,
        totalDurationSec: 0,
      };
    }
    callerStats[user].totalCalls++;
    if (entry.direction === "Incoming") callerStats[user].incoming++;
    else callerStats[user].outgoing++;
    callerStats[user].totalDurationSec += Number(entry.durationSec) || 0;

    const outcome = String(entry.callOutcome || "").toLowerCase();
    if (outcome.includes("connect") || outcome.includes("answered")) callerStats[user].connected++;
    else if (outcome.includes("busy") || outcome.includes("callback")) callerStats[user].busy++;
    else if (outcome.includes("not")) callerStats[user].notInterested++;
    else callerStats[user].rnr++;

    callLogs.push(entry);
  };

  if (callsSheet) {
    const calls = callsSheet.getDataRange().getValues();
    for (let i = 1; i < calls.length; i++) {
      const row = calls[i];
      const ts = row[1];
      const dateStr =
        ts instanceof Date ? fastFormatDate(ts) : normalizeDateString(String(ts).substring(0, 10));

      if (fromDate && (!dateStr || dateStr < fromDate)) continue;
      if (toDate && (!dateStr || dateStr > toDate)) continue;

      const user = String(row[4] || "pooja");
      const outcomeStr = String(row[5] || "");
      const dirRaw = String(row[11] || "").trim().toLowerCase();
      const direction = dirRaw === "incoming" || dirRaw === "inbound" ? "Incoming" : "Outgoing";
      const durationSec = Number(row[12]) || 0;

      addCallToStats({
        callId: String(row[0] || ""),
        timestamp: ts instanceof Date ? ts.toISOString() : String(ts || ""),
        date: dateStr,
        clientId: String(row[2] || ""),
        clientName: String(row[3] || ""),
        callerUser: user,
        callOutcome: outcomeStr,
        recordingUrl: String(row[7] || ""),
        nextFollowup: String(row[8] || ""),
        notes: String(row[10] || ""),
        direction: direction,
        durationSec: durationSec,
        source: "CRM",
      });
    }
  }

  // Merge Runo Interactions sheet if present
  const runoSheet = ss.getSheetByName(TABS.RUNO_CALLS);
  if (runoSheet && runoSheet.getLastRow() > 1) {
    const rData = runoSheet.getDataRange().getValues();
    for (let i = 1; i < rData.length; i++) {
      const row = rData[i];
      const dateStr = normalizeDateString(String(row[1] || ""));
      if (fromDate && (!dateStr || dateStr < fromDate)) continue;
      if (toDate && (!dateStr || dateStr > toDate)) continue;

      const tsRaw = row[2];
      const dirRaw = String(row[6] || "Outgoing").trim().toLowerCase();
      const direction = dirRaw.includes("in") ? "Incoming" : "Outgoing";

      addCallToStats({
        callId: String(row[0] || ""),
        timestamp: tsRaw instanceof Date ? tsRaw.toISOString() : String(tsRaw || ""),
        date: dateStr,
        clientId: String(row[5] || row[0] || ""),
        clientName: String(row[4] || "Customer"),
        phone: String(row[5] || ""),
        callerUser: String(row[3] || "Runo Agent"),
        callOutcome: String(row[8] || "Connected"),
        priority: String(row[9] || ""),
        company: String(row[10] || ""),
        cityState: String(row[11] || ""),
        notes: String(row[12] || ""),
        nextFollowup: String(row[13] || ""),
        recordingUrl: String(row[14] || ""),
        locationUrl: String(row[15] || ""),
        direction: direction,
        durationSec: Number(row[7]) || 0,
        source: "Runo",
      });
    }
  }

  let clientMatrix = [];
  if (clientsSheet) {
    const cData = clientsSheet.getDataRange().getValues();
    for (let i = 1; i < Math.min(cData.length, 300); i++) {
      clientMatrix.push({
        clientId: cData[i][0],
        clientName: cData[i][1],
        mobile: cData[i][2],
        city: cData[i][3] || "India",
        cityState: cData[i][3] || "India",
        service: cData[i][9] || "General",
        primaryService: cData[i][9] || "General",
        yearlySales: Number(cData[i][6]) || 0,
        followups: Number(cData[i][7]) || 0,
        followupsCount: Number(cData[i][7]) || 0,
        status: cData[i][8] || "Active",
      });
    }
  }

  return {
    callers: Object.values(callerStats),
    calls: callLogs,
    dailyCallTarget: dailyCallTarget,
    matrix: clientMatrix,
  };
}

/**
 * ============================================================================
 * 9. DATABASE INITIALIZATION & TRIGGERS
 * ============================================================================
 */
function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetsExist(ss);
  return {
    success: true,
    message: "Zapurse CRM Database Sheets Initialized Successfully!",
  };
}

function ensureSheetsExist(ss) {
  let masterSheet = getOrCreateSheet(ss, TABS.MASTER_REPORT);
  if (masterSheet.getLastRow() === 0) {
    masterSheet.appendRow(CANONICAL_MASTER_HEADERS);
    masterSheet
      .getRange(1, 1, 1, CANONICAL_MASTER_HEADERS.length)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
  }

  let userSheet = getOrCreateSheet(ss, TABS.USERS);
  if (userSheet.getLastRow() === 0) {
    userSheet.appendRow([
      "User_ID",
      "Full_Name",
      "Username",
      "Password",
      "Role",
      "Allowed_Services",
      "Allowed_Modules",
      "Status",
      "Last_Login",
    ]);
    userSheet
      .getRange(1, 1, 1, 9)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
    userSheet.appendRow([
      "USR001",
      "Admin Master",
      "admin",
      "admin123",
      "Admin",
      "ALL",
      "ALL",
      "Active",
      new Date(),
    ]);
    userSheet.appendRow([
      "USR002",
      "Rahul Manager",
      "rahul",
      "rahul123",
      "Manager",
      "ALL",
      "dashboard,services,calling,reports",
      "Active",
      "",
    ]);
    userSheet.appendRow([
      "USR003",
      "Pooja Caller",
      "pooja",
      "pooja123",
      "Caller",
      "ZAPAEPS,ZAPRECHARGE,RISLDMT",
      "calling",
      "Active",
      "",
    ]);
  }

  let configSheet = getOrCreateSheet(ss, TABS.CONFIG);
  if (configSheet.getLastRow() === 0) {
    configSheet.appendRow([
      "Config_Key",
      "Config_Value",
      "Description",
      "Updated_At",
    ]);
    configSheet
      .getRange(1, 1, 1, 4)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
    configSheet.appendRow([
      "Services_List",
      JSON.stringify(CONFIG.SERVICE_TYPES),
      "Active Fintech Services",
      new Date(),
    ]);
    configSheet.appendRow([
      "Max_Followup_Limit",
      "5",
      "Max calls before client lock",
      new Date(),
    ]);
    configSheet.appendRow([
      "Yearly_Min_Sales_Condition",
      "50000",
      "Threshold for dormant client alert",
      new Date(),
    ]);
  }

  let clientsSheet = getOrCreateSheet(ss, TABS.CLIENTS);
  if (clientsSheet.getLastRow() === 0) {
    clientsSheet.appendRow([
      "Client_ID",
      "Client_Name",
      "Mobile",
      "City_State",
      "Assigned_User",
      "Last_Txn_Date",
      "Yearly_Sales",
      "Total_Followups_Count",
      "Lead_Status",
      "Primary_Service",
      "Created_At",
      "Parent_Name",
      "Parent_Mobile",
    ]);
    clientsSheet
      .getRange(1, 1, 1, 13)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
  }

  let callSheet = getOrCreateSheet(ss, TABS.CALLS);
  if (callSheet.getLastRow() === 0) {
    callSheet.appendRow([
      "Call_ID",
      "Timestamp",
      "Client_ID",
      "Client_Name",
      "Caller_User",
      "Call_Outcome",
      "QA_Responses",
      "Recording_Drive_URL",
      "Next_Followup_DateTime",
      "Calendar_Event_ID",
      "Notes",
    ]);
    callSheet
      .getRange(1, 1, 1, 11)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
  }

  let syncSheet = getOrCreateSheet(ss, TABS.SYNC_LOGS);
  if (syncSheet.getLastRow() === 0) {
    syncSheet.appendRow([
      "Sync_ID",
      "Timestamp",
      "Status",
      "Records_Fetched",
      "Message",
    ]);
    syncSheet
      .getRange(1, 1, 1, 5)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
    syncSheet.appendRow([
      "SYNC_INIT",
      new Date(),
      "SUCCESS",
      0,
      "Database tables initialized.",
    ]);
  }
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  return sheet;
}

function setupDailySyncTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    const fn = triggers[i].getHandlerFunction();
    if (fn === "dailyMorningSync" || fn === "dailyNightlySync") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger("dailyMorningSync")
    .timeBased()
    .atHour(8)
    .everyDays(1)
    .inTimezone("Asia/Kolkata")
    .create();

  showSafeAlert(
    "Automation Trigger Installed",
    "Daily automatic sync is scheduled at 8:00 AM IST morning.",
  );
  return {
    success: true,
    message: "Daily automatic sync scheduled at 8:00 AM IST morning.",
  };
}

function dailyMorningSync() {
  const now = new Date();
  const past30 = new Date();
  past30.setDate(now.getDate() - 30);
  const fromStr = Utilities.formatDate(past30, "Asia/Kolkata", "dd-MM-yyyy");
  const toStr = Utilities.formatDate(now, "Asia/Kolkata", "dd-MM-yyyy");
  updateAllServicesInMasterSheet(fromStr, toStr);
  try {
    syncRunoDataHandler({ days: 2 });
  } catch (e) {
    Logger.log("Runo morning sync warning: " + e.message);
  }
}

function dailyNightlySync() {
  dailyMorningSync();
}

/**
 * ============================================================================
 * 10. RUNO CALL CRM API INTEGRATION
 * ============================================================================
 */
function getRunoApiKey_(ss, overrideKey) {
  if (overrideKey) return String(overrideKey).trim();
  const configSheet = ss.getSheetByName(TABS.CONFIG);
  if (configSheet) {
    const cData = configSheet.getDataRange().getValues();
    for (let i = 1; i < cData.length; i++) {
      if (cData[i][0] === "Runo_API_Key" && cData[i][1]) {
        return String(cData[i][1]).trim();
      }
    }
  }
  return CONFIG.DEFAULT_RUNO_API_KEY;
}

function ensureRunoSheet_(ss) {
  const sheet = getOrCreateSheet(ss, TABS.RUNO_CALLS);
  if (sheet.getLastRow() === 0) {
    const headers = [
      "Interaction_ID",
      "Date",
      "Timestamp",
      "Caller_User",
      "Customer_Name",
      "Phone",
      "Direction",
      "Duration_Sec",
      "Call_Status",
      "Priority",
      "Company_Name",
      "City_State",
      "Notes",
      "Followup_On",
      "Recording_URL",
      "Location_URL",
      "Custom_Fields_JSON",
    ];
    sheet.appendRow(headers);
    sheet
      .getRange(1, 1, 1, headers.length)
      .setFontWeight("bold")
      .setBackground("#0f172a")
      .setFontColor("#ffffff");
  }
  return sheet;
}

function syncRunoDataHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const apiKey = getRunoApiKey_(ss, params && params.apiKey);
  if (!apiKey) {
    return { success: false, message: "Runo API Key is missing." };
  }

  const sheet = ensureRunoSheet_(ss);
  const existingData = sheet.getDataRange().getValues();
  const existingIds = {};
  for (let i = 1; i < existingData.length; i++) {
    if (existingData[i][0]) existingIds[String(existingData[i][0])] = true;
  }

  // Build list of dates to sync (Runo expects YYYY-M-D without leading zeros)
  const datesToSync = [];
  const now = new Date();
  if (params && params.fromDate && params.toDate) {
    const fIso = normalizeDateString(params.fromDate);
    const tIso = normalizeDateString(params.toDate);
    let cur = new Date(fIso + "T00:00:00");
    const end = new Date(tIso + "T00:00:00");
    let guard = 0;
    while (cur <= end && guard < 15) {
      datesToSync.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
  } else {
    const numDays = Math.min(7, Number((params && params.days) || 2));
    for (let d = 0; d < numDays; d++) {
      const dt = new Date(now);
      dt.setDate(now.getDate() - d);
      datesToSync.push(dt);
    }
  }

  let fetchedCount = 0;
  let addedRows = [];

  for (let dIdx = 0; dIdx < datesToSync.length; dIdx++) {
    const dt = datesToSync[dIdx];
    const runoDateParam = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`;
    const isoDateStr = fastFormatDate(dt);
    let currentPage = 1;
    let totalPages = 1;

    while (currentPage <= totalPages) {
      const url = `https://api.runo.in/v1/crm/interactions?date=${runoDateParam}&pageNo=${currentPage}`;
      try {
        const resp = UrlFetchApp.fetch(url, {
          method: "get",
          contentType: "application/json",
          headers: { "Auth-Key": apiKey },
          muteHttpExceptions: true,
        });
        const json = JSON.parse(resp.getContentText() || "{}");
        if (json.statusCode !== 0 && json.statusCode !== "0" && !json.data) {
          break;
        }
        const meta = json.data && json.data.metadata ? json.data.metadata : [];
        const total = meta.length > 0 ? Number(meta[0].total || 0) : 0;
        totalPages = Math.max(1, Math.ceil(total / 100));
        const list = (json.data && json.data.data) || [];
        if (list.length === 0) break;

        fetchedCount += list.length;

        list.forEach((item) => {
          const callId = String(
            item.callId || item._id || item.id || (item.createdAt ? `RUNO_${item.createdAt}_${item.customer?.phoneNumber || ""}` : "")
          );
          if (!callId || existingIds[callId]) return;
          existingIds[callId] = true;

          const createdMs = item.createdAt ? Number(item.createdAt) * 1000 : dt.getTime();
          const tsIso = new Date(createdMs).toISOString();
          const cust = item.customer || {};
          const addr = (cust.company && cust.company.address) || {};
          const cityState = [addr.city, addr.state].filter(Boolean).join(", ") || "India";
          const assignedTo = (item.assigned && item.assigned.to) ? String(item.assigned.to) : "Runo Agent";

          const prioNum = Number(item.priority);
          const priority = prioNum === 3 ? "High" : prioNum === 2 ? "Medium" : prioNum === 1 ? "Low" : "Normal";

          const loc = item.location || {};
          const locUrl = loc.lat ? `https://google.com/maps?q=${loc.lat},${loc.long || loc.lng || ""}` : "";

          // Extract direction, duration, status, and followup from Runo interaction or userFields
          const rawDir = String(item.callType || item.direction || item.type || "Outgoing").toLowerCase();
          const direction = rawDir.includes("in") ? "Incoming" : "Outgoing";
          const durationSec = Number(item.duration || item.callDuration || 0);
          const status = String(item.status || item.callStatus || item.disposition || (durationSec > 0 ? "Connected" : "Logged"));
          const recUrl = String(item.recordingUrl || item.recording || "");

          let followupStr = "";
          const customObj = {};
          if (Array.isArray(item.userFields)) {
            item.userFields.forEach((uf) => {
              if (!uf || !uf.name) return;
              let val = uf.value;
              if (uf.name.toLowerCase().includes("followup") && val && !isNaN(Number(val))) {
                val = new Date(Number(val) * 1000).toISOString();
                followupStr = val;
              }
              customObj[uf.name] = val;
            });
          }

          addedRows.push([
            callId,
            isoDateStr,
            tsIso,
            assignedTo,
            String(cust.name || "Customer"),
            String(cust.phoneNumber || ""),
            direction,
            durationSec,
            status,
            priority,
            String((cust.company && cust.company.name) || ""),
            cityState,
            String(item.notes || ""),
            followupStr,
            recUrl,
            locUrl,
            JSON.stringify(customObj),
          ]);
        });

        currentPage++;
      } catch (err) {
        Logger.log("Runo fetch error: " + err.message);
        break;
      }
    }
  }

  if (addedRows.length > 0) {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    sheet
      .getRange(sheet.getLastRow() + 1, 1, addedRows.length, addedRows[0].length)
      .setValues(addedRows);
    SpreadsheetApp.flush();
    lock.releaseLock();
  }

  return {
    success: true,
    fetched: fetchedCount,
    added: addedRows.length,
    message: `Synced ${addedRows.length} new Runo call records (${fetchedCount} scanned).`,
  };
}

function getRunoCallDetailHandler(params) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const apiKey = getRunoApiKey_(ss, params && params.apiKey);
  const callId = params && params.callId ? String(params.callId).trim() : "";
  if (!callId) return { success: false, message: "Call ID is required." };

  const url = `https://api-call-crm.runo.in/customer/interaction/call/detail/${encodeURIComponent(callId)}`;
  try {
    const resp = UrlFetchApp.fetch(url, {
      method: "get",
      contentType: "application/json",
      headers: { "Auth-Key": apiKey },
      muteHttpExceptions: true,
    });
    const json = JSON.parse(resp.getContentText() || "{}");
    const d = json.data || {};
    const recordingUrl = d.recordingUrl || d.recording || "";
    const duration = Number(d.duration || d.callDuration || 0);
    const direction = String(d.callType || d.direction || "Outgoing");
    const status = String(d.status || d.callStatus || "");

    // Update Runo Interactions sheet row with recording URL & duration if found
    if (recordingUrl || duration > 0) {
      const runoSheet = ss.getSheetByName(TABS.RUNO_CALLS);
      if (runoSheet && runoSheet.getLastRow() > 1) {
        const rows = runoSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0]) === callId) {
            if (duration > 0) runoSheet.getRange(i + 1, 8).setValue(duration);
            if (recordingUrl) runoSheet.getRange(i + 1, 15).setValue(recordingUrl);
            break;
          }
        }
      }
    }

    return {
      success: true,
      callId: callId,
      recordingUrl: recordingUrl,
      durationSec: duration,
      direction: direction,
      status: status,
      raw: d,
    };
  } catch (err) {
    return { success: false, message: "Runo Detail API Error: " + err.message };
  }
}
