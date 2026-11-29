'use strict';

const crypto = require('crypto');

const INTERVAL_MS = 15000;
const GENESIS_HASH = '0'.repeat(64);

function createSlaMonitor({ database, bridge, gatewayReady }) {
  let interval = null;
  let probing = Promise.resolve();
  let previousHash = GENESIS_HASH;
  let verifiedProbeCount = 0;
  let chainValid = true;

  function hashProbe(previous, checkedAt, overallUp, latencyUs) {
    return crypto.createHash('sha256')
      .update(previous + checkedAt + overallUp + String(latencyUs))
      .digest('hex');
  }

  async function verifyProbeChain() {
    const probes = await database.all(
      'SELECT checked_at, overall_up, c11_latency_us, probe_hash FROM infrastructure_heartbeats ORDER BY id ASC'
    );
    let expectedPrevious = GENESIS_HASH;
    let verified = 0;
    let valid = true;
    for (const probe of probes) {
      const expectedHash = hashProbe(
        expectedPrevious,
        probe.checked_at,
        Number(probe.overall_up),
        probe.c11_latency_us
      );
      if (expectedHash !== probe.probe_hash) {
        valid = false;
        break;
      }
      expectedPrevious = probe.probe_hash;
      verified += 1;
    }
    previousHash = probes.length ? String(probes[probes.length - 1].probe_hash) : GENESIS_HASH;
    verifiedProbeCount = verified;
    chainValid = valid;
    return { valid, verified_probes: verified, total_probes: probes.length, latest_probe_hash: previousHash };
  }

  async function sendAlert(message, details) {
    const webhookUrl = String(process.env.ALERT_WEBHOOK_URL || '').trim();
    if (!webhookUrl) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const body = {
      text: message,
      content: message,
      chat_id: process.env.ALERT_TELEGRAM_CHAT_ID || undefined,
      details: details || undefined,
    };
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        console.error('[SLA] Webhook d’alerte refusé:', response.status);
      }
    } catch (error) {
      console.error('[SLA] Échec du webhook d’alerte:', error.message);
    } finally {
      clearTimeout(timeout);
    }
  }

  function notifyFailover(details) {
    return sendAlert('Failover du moteur C11 BAL’ART: restauration depuis le journal Merkle.', details);
  }

  async function probeOnce() {
    const checkedAt = new Date().toISOString();
    const rssBytes = process.memoryUsage().rss;
    const maxRssMb = Number(process.env.SLA_MAX_RSS_MB || 512);
    const nodeOk = process.uptime() > 0
      && Number.isFinite(rssBytes)
      && rssBytes > 0
      && rssBytes <= maxRssMb * 1024 * 1024;
    let c11EngineOk = false;
    let c11LatencyUs = null;
    let dbOk = false;
    let dbLatencyMs = null;
    let gatewaysReady = false;

    const c11Started = process.hrtime.bigint();
    try {
      const response = await bridge.ping();
      c11LatencyUs = Number((process.hrtime.bigint() - c11Started) / 1000n);
      c11EngineOk = response.pong === true;
    } catch (error) {
      console.error('[SLA] Sonde C11 échouée:', error.message);
    }

    const dbStarted = process.hrtime.bigint();
    try {
      const row = await database.get('SELECT 1 AS ok');
      dbLatencyMs = Number(process.hrtime.bigint() - dbStarted) / 1e6;
      dbOk = Number(row && row.ok) === 1;
    } catch (error) {
      console.error('[SLA] Sonde base de données échouée:', error.message);
    }

    try {
      gatewaysReady = Boolean(await gatewayReady());
    } catch (error) {
      console.error('[SLA] État des passerelles indisponible:', error.message);
    }

    const overallUp = nodeOk && c11EngineOk && dbOk && gatewaysReady && chainValid;
    const overallUpBit = overallUp ? 1 : 0;
    const probeHash = hashProbe(previousHash, checkedAt, overallUpBit, c11LatencyUs);
    try {
      await database.run(
        `INSERT INTO infrastructure_heartbeats
          (checked_at, node_ok, c11_engine_ok, c11_latency_us, db_ok, db_latency_ms,
           gateway_ready, overall_up, probe_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [checkedAt, nodeOk ? 1 : 0, c11EngineOk ? 1 : 0, c11LatencyUs, dbOk ? 1 : 0,
          dbLatencyMs, gatewaysReady ? 1 : 0, overallUpBit, probeHash]
      );
      previousHash = probeHash;
      if (chainValid) verifiedProbeCount += 1;
    } catch (error) {
      console.error('[SLA] Échec de persistance du heartbeat:', error.message);
      await sendAlert('Échec de persistance des sondes SLA BAL’ART.', { error: error.message });
      throw error;
    }

    if (!overallUp) {
      await sendAlert('Sonde SLA BAL’ART en échec.', {
        checked_at: checkedAt,
        node_ok: nodeOk,
        c11_engine_ok: c11EngineOk,
        db_ok: dbOk,
        gateway_ready: gatewaysReady,
        rss_bytes: rssBytes,
      });
    }
    return {
      checked_at: checkedAt,
      overall_up: overallUpBit,
      c11_latency_us: c11LatencyUs,
      probe_hash: probeHash,
    };
  }

  function probe() {
    probing = probing.catch(() => {}).then(probeOnce);
    return probing;
  }

  async function verifyChainExclusive() {
    await probing.catch(() => {});
    return verifyProbeChain();
  }

  async function start({ enabled = process.env.NODE_ENV !== 'test' } = {}) {
    await verifyProbeChain();
    if (!enabled) return;
    await probe();
    interval = setInterval(() => {
      probe().catch(error => console.error('[SLA] Sonde périodique impossible:', error.message));
    }, INTERVAL_MS);
    if (typeof interval.unref === 'function') interval.unref();
  }

  function stop() {
    if (interval) clearInterval(interval);
    interval = null;
  }

  async function getPublicSla() {
    const counts = await database.get(
      `SELECT COUNT(*) AS total_probes, COALESCE(SUM(overall_up), 0) AS up_probes,
        COUNT(c11_latency_us) AS latency_samples
       FROM (
         SELECT overall_up, c11_latency_us FROM infrastructure_heartbeats
         ORDER BY id ASC LIMIT ?
       )`,
      [verifiedProbeCount]
    );
    const total = Number(counts.total_probes) || 0;
    const samples = Number(counts.latency_samples) || 0;
    const percentile = async fraction => {
      if (!samples) return null;
      const offset = Math.max(0, Math.ceil(fraction * samples) - 1);
      const row = await database.get(
        `SELECT c11_latency_us FROM (
           SELECT c11_latency_us FROM infrastructure_heartbeats ORDER BY id ASC LIMIT ?
         ) WHERE c11_latency_us IS NOT NULL
         ORDER BY c11_latency_us ASC LIMIT 1 OFFSET ?`,
        [verifiedProbeCount, offset]
      );
      return row ? Number(row.c11_latency_us) : null;
    };
    const latest = await database.get(
      'SELECT overall_up, probe_hash FROM infrastructure_heartbeats ORDER BY id DESC LIMIT 1'
    );
    const failovers = await database.get(
      "SELECT value FROM infrastructure_sla_state WHERE key = 'failover_recoveries'"
    );
    const startedAt = await database.get(
      "SELECT value FROM infrastructure_sla_state WHERE key = 'started_at'"
    );
    const operational = Boolean(latest && Number(latest.overall_up) === 1 && chainValid);
    return {
      status: operational ? 'OPERATIONAL' : 'DEGRADED',
      uptime_percentage: total ? (Number(counts.up_probes) / total) * 100 : 0,
      total_verified_probes: verifiedProbeCount,
      c11_p50_us: await percentile(0.5),
      c11_p99_us: await percentile(0.99),
      failover_recoveries: Number(failovers && failovers.value) || 0,
      latest_probe_hash: latest ? latest.probe_hash : null,
      started_at: startedAt ? startedAt.value : null,
      hash_chain_valid: chainValid,
    };
  }

  return { start, stop, probe, verifyProbeChain: verifyChainExclusive, getPublicSla, notifyFailover };
}

module.exports = { createSlaMonitor };
