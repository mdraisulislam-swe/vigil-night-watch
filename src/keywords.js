// Authoritative keyword table (Rule Language §2). Drives features.js, the verifier and the LLM prompt.
const OUT4 = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];

// kind: count | distinct | sum | max | last | mins
// key: account | customer | card | device | payee   (shared with the current event)
// win: window minutes (null = no window), inc: current event also counts if it qualifies
// field: event path for distinct/sum/max/last, filter: extra predicate on a history event
// empty: value when nothing counts (0) or undefined (= missing)
const F = {};
const def = (name, d, desc) => { F[name] = { ...d, desc }; };

def('f.agents_90m', { kind: 'distinct', types: ['MFS_CASHOUT'], key: 'account', win: 90, inc: true, field: 'agent_id', empty: 0 },
  'number of different MFS agents among MFS cash-outs of the same account in the 90 minutes before this event, current event included');
def('f.bills_20m', { kind: 'count', types: ['BILL_PAY'], key: 'account', win: 20, inc: false, empty: 0 },
  'number of earlier bill payments of the same account in the 20 minutes before this event');
def('f.card_30m', { kind: 'count', types: ['CARD_TXN'], key: 'card', win: 30, inc: false, empty: 0 },
  'number of earlier card payments with the same card in the 30 minutes before this event');
def('f.card_cnt_5m', { kind: 'count', types: ['CARD_TXN'], key: 'card', win: 5, inc: false, empty: 0 },
  'number of earlier card payments with the same card in the 5 minutes before this event');
def('f.card_count_10m', { kind: 'count', types: ['CARD_TXN'], key: 'card', win: 10, inc: false, empty: 0 },
  'number of earlier card payments with the same card in the 10 minutes before this event');
def('f.card_max_120m', { kind: 'max', types: ['CARD_TXN'], key: 'card', win: 120, inc: true, field: 'amount' },
  'largest amount among card payments with the same card in the 120 minutes before this event, current event included; missing if none');
def('f.card_max_30m', { kind: 'max', types: ['CARD_TXN'], key: 'card', win: 30, inc: false, field: 'amount' },
  'largest amount among earlier card payments with the same card in the 30 minutes before this event; missing if none');
def('f.card_txn_15m', { kind: 'count', types: ['CARD_TXN'], key: 'card', win: 15, inc: false, empty: 0 },
  'number of earlier card payments with the same card in the 15 minutes before this event');
def('f.cash_count_60m', { kind: 'count', types: ['MFS_CASHOUT'], key: 'customer', win: 60, inc: false, empty: 0 },
  'number of earlier MFS cash-outs of the same customer in the 60 minutes before this event');
def('f.cash_max_45m', { kind: 'max', types: ['MFS_CASHOUT'], key: 'account', win: 45, inc: false, field: 'amount' },
  'largest amount among earlier MFS cash-outs of the same account in the 45 minutes before this event; missing if none');
def('f.cashouts_10m', { kind: 'count', types: ['MFS_CASHOUT'], key: 'account', win: 10, inc: false, empty: 0 },
  'number of earlier MFS cash-outs of the same account in the 10 minutes before this event');
def('f.cp_senders_30m', { kind: 'distinct', types: ['TRANSFER'], key: 'payee', win: 30, inc: true, field: 'account_id', empty: 0 },
  'number of different sending accounts among transfers to the same payee account in the 30 minutes before this event, current event included');
def('f.cust_amt_60m', { kind: 'sum', types: ['TRANSFER', 'LOGIN'], key: 'customer', win: 60, inc: false, field: 'amount', empty: 0 },
  'sum of amounts over earlier transfers or logins of the same customer in the 60 minutes before this event');
def('f.dev_big_60m', { kind: 'count', types: ['TRANSFER', 'MFS_CASHOUT'], key: 'device', win: 60, inc: false, empty: 0,
  filter: (e) => typeof e.amount === 'number' && e.amount >= 10000 },
  'number of earlier transfers or MFS cash-outs from the same device with amount at least 10000 in the 60 minutes before this event');
def('f.dev_fail_30m', { kind: 'count', types: ['LOGIN'], key: 'device', win: 30, inc: false, empty: 0, filter: (e) => e.success === false },
  'number of earlier failed logins on the same device in the 30 minutes before this event');
def('f.dev_people_60m', { kind: 'distinct', types: ['LOGIN', 'TRANSFER'], key: 'device', win: 60, inc: false, field: 'customer.id', empty: 0 },
  'number of different customers among earlier logins or transfers on the same device in the 60 minutes before this event');
def('f.devices_60m', { kind: 'distinct', types: ['LOGIN'], key: 'customer', win: 60, inc: false, field: 'device_id', empty: 0 },
  'number of different devices among earlier logins of the same customer in the 60 minutes before this event');
def('f.failed_25m', { kind: 'count', types: ['LOGIN'], key: 'customer', win: 25, inc: false, empty: 0, filter: (e) => e.success === false },
  'number of earlier failed logins of the same customer in the 25 minutes before this event');
for (const n of [20, 30, 45, 60]) {
  def(`f.failed_logins_${n}m`, { kind: 'count', types: ['LOGIN'], key: 'customer', win: n, inc: false, empty: 0, filter: (e) => e.success === false },
    `number of earlier failed logins of the same customer in the ${n} minutes before this event`);
}
def('f.last_memo', { kind: 'last', types: ['TRANSFER'], key: 'account', field: 'memo' },
  'memo of the latest earlier transfer of the same account; missing if none or it has no memo');
def('f.last_out_memo', { kind: 'last', types: ['TRANSFER', 'MFS_CASHOUT'], key: 'account', field: 'memo' },
  'memo of the latest earlier transfer or MFS cash-out of the same account; missing if none or it has no memo');
def('f.last_reset_method', { kind: 'last', types: ['PASSWORD_RESET'], key: 'customer', field: 'method' },
  'method of the latest earlier password reset of the same customer; missing if none');
def('f.mins_since_device_change', { kind: 'mins', types: ['DEVICE_CHANGE'], key: 'customer' },
  'whole minutes since the latest earlier device change of the same customer; missing if none');
def('f.mins_since_fail', { kind: 'mins', types: ['LOGIN'], key: 'customer', filter: (e) => e.success === false },
  'whole minutes since the latest earlier failed login of the same customer; missing if none');
def('f.mins_since_login', { kind: 'mins', types: ['LOGIN'], key: 'customer', filter: (e) => e.success === true },
  'whole minutes since the latest earlier successful login of the same customer; missing if none');
def('f.mins_since_out', { kind: 'mins', types: OUT4, key: 'account' },
  'whole minutes since the latest earlier outgoing payment (transfer, MFS cash-out, card payment or bill payment) of the same account; missing if none');
def('f.mins_since_reset', { kind: 'mins', types: ['PASSWORD_RESET'], key: 'customer' },
  'whole minutes since the latest earlier password reset of the same customer; missing if none');
def('f.mins_since_sim_swap', { kind: 'mins', types: ['SIM_SWAP'], key: 'customer' },
  'whole minutes since the latest earlier SIM swap of the same customer; missing if none');
def('f.new_device', { kind: 'last', types: ['DEVICE_CHANGE'], key: 'customer', field: 'new_device_id' },
  'new device id of the latest earlier device change of the same customer; missing if none');
def('f.out_cnt_60m', { kind: 'count', types: OUT4, key: 'account', win: 60, inc: false, empty: 0 },
  'number of earlier outgoing payments (transfers, MFS cash-outs, card payments or bill payments) of the same account in the 60 minutes before this event');
for (const n of [10, 15, 20, 25, 30]) {
  def(`f.out_count_${n}m`, { kind: 'count', types: OUT4, key: 'account', win: n, inc: false, empty: 0 },
    `number of earlier outgoing payments (transfers, MFS cash-outs, card payments or bill payments) of the same account in the ${n} minutes before this event`);
}
def('f.out_new_sum_90m', { kind: 'sum', types: ['TRANSFER'], key: 'account', win: 90, inc: false, field: 'amount', empty: 0,
  filter: (e) => e.counterparty?.first_seen === null || e.counterparty?.first_seen === undefined },
  'sum of amounts over earlier transfers of the same account to never-before-paid payees (first_seen null) in the 90 minutes before this event');
def('f.out_sum_30m_inc', { kind: 'sum', types: OUT4, key: 'account', win: 30, inc: true, field: 'amount', empty: 0 },
  'sum of amounts over outgoing payments (transfers, MFS cash-outs, card payments or bill payments) of the same account in the 30 minutes before this event, current event included');
for (const n of [15, 30, 60, 90]) {
  def(`f.out_sum_${n}m`, { kind: 'sum', types: OUT4, key: 'account', win: n, inc: false, field: 'amount', empty: 0 },
    `sum of amounts over earlier outgoing payments (transfers, MFS cash-outs, card payments or bill payments) of the same account in the ${n} minutes before this event, current event not included`);
}
def('f.payers_60m', { kind: 'distinct', types: ['TRANSFER'], key: 'payee', win: 60, inc: false, field: 'account_id', empty: 0 },
  'number of different sending accounts among earlier transfers to the same payee account in the 60 minutes before this event');
def('f.senders_15m', { kind: 'distinct', types: ['TRANSFER'], key: 'payee', win: 15, inc: true, field: 'account_id', empty: 0 },
  'number of different sending accounts among transfers to the same payee account in the 15 minutes before this event, current event included');
def('f.senders_to_cp_60m', { kind: 'distinct', types: ['TRANSFER'], key: 'payee', win: 60, inc: true, field: 'account_id', empty: 0 },
  'number of different sending accounts among transfers to the same payee account in the 60 minutes before this event, current event included');
def('f.small_card_10m', { kind: 'count', types: ['CARD_TXN'], key: 'card', win: 10, inc: false, empty: 0,
  filter: (e) => typeof e.amount === 'number' && e.amount <= 100 },
  'number of earlier card payments with the same card with amount at most 100 in the 10 minutes before this event');
def('f.tr_max_60m', { kind: 'max', types: ['TRANSFER'], key: 'account', win: 60, inc: false, field: 'amount' },
  'largest amount among earlier transfers of the same account in the 60 minutes before this event; missing if none');

export const FEATURES = F;

export const BUILTINS = {
  'account.balance': 'what the customer could still spend from the account just before this event (available balance)',
  'txn.hour': 'hour of the Dhaka clock when the event happened, 0-23',
  'txn.geo_is_home': 'whether the event geo is exactly the customer home_geo',
  'txn.amount_pct_of_monthly_avg': 'floor(amount*100/max(1, avg_monthly_out))',
  'counterparty.is_new': 'transfer to a payee this customer has never paid before (first_seen is null)',
  'counterparty.first_seen_days': 'how many calendar days ago the customer first paid this payee',
  'counterparty.confirmed_fraud': 'analysts confirmed this payee as a fraudster',
  'counterparty.mins_since_beneficiary_add': 'whole minutes since the customer last added this payee as a beneficiary',
};

export const EVENT_FIELDS = [
  'event.type', 'event.amount', 'event.account_id', 'event.customer.id', 'event.customer.segment',
  'event.customer.age_band', 'event.customer.account_age_days', 'event.customer.last_active_days',
  'event.customer.avg_monthly_out', 'event.customer.home_geo', 'event.geo', 'event.device_id', 'event.rail',
  'event.memo', 'event.counterparty.account_id', 'event.counterparty.bank', 'event.counterparty.name',
  'event.counterparty.first_seen', 'event.agent_id', 'event.card_id', 'event.merchant.id',
  'event.merchant.category', 'event.merchant.country', 'event.entry_mode', 'event.biller_category',
  'event.source', 'event.source_country', 'event.success', 'event.old_device_id', 'event.new_device_id',
  'event.method', 'event.beneficiary.account_id', 'event.beneficiary.bank', 'event.beneficiary.name',
  'event.ref_seq', 'event.verdict',
];

export const OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'contains_any', 'is_missing'];

/** True if the name is defined by the keyword table (graded in facts unless it is event.*). */
export const isKnownFact = (n) => n in FEATURES || n in BUILTINS || EVENT_FIELDS.includes(n);
/** Facts echoed in the response: table keywords that are not event.* fields. */
export const isReportedFact = (n) => n in FEATURES || n in BUILTINS;
