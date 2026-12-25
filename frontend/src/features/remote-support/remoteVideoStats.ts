interface VideoCounters {
  timestamp: number;
  bytes: number;
  received: number;
  lost: number;
  decoded: number;
  decodeSeconds: number;
  buffered: number;
  bufferSeconds: number;
}

export function videoStats(
  report: RTCStatsReport,
  previous?: VideoCounters,
) {
  const reports = Array.from(report.values());
  const video = reports.find((entry) =>
    entry.type === 'inbound-rtp' && entry.kind === 'video');
  if (!video) return null;
  const counters: VideoCounters = {
    timestamp: video.timestamp,
    bytes: video.bytesReceived,
    received: video.packetsReceived,
    lost: video.packetsLost,
    decoded: video.framesDecoded,
    decodeSeconds: video.totalDecodeTime,
    buffered: video.jitterBufferEmittedCount,
    bufferSeconds: video.jitterBufferDelay,
  };
  const transport = report.get(video.transportId);
  const pair = transport && report.get(transport.selectedCandidatePairId);
  const elapsed = previous ? counters.timestamp - previous.timestamp : 0;
  const rate = (key: keyof VideoCounters, denominator: number, scale = 1) => {
    if (!previous || denominator <= 0) return undefined;
    const delta = counters[key] - previous[key];
    return Number.isFinite(delta) && delta >= 0 ? delta * scale / denominator : undefined;
  };
  const packets = previous
    ? counters.received - previous.received + Math.max(0, counters.lost - previous.lost)
    : 0;
  return {
    counters,
    received: {
      width: video.frameWidth as number | undefined,
      height: video.frameHeight as number | undefined,
      fps: rate('decoded', elapsed, 1_000),
      kbps: rate('bytes', elapsed, 8),
      loss: rate('lost', packets, 100),
      rttMs: typeof pair?.currentRoundTripTime === 'number'
        ? pair.currentRoundTripTime * 1_000 : undefined,
      decodeMs: rate('decodeSeconds', counters.decoded - (previous?.decoded ?? 0), 1_000),
      bufferMs: rate('bufferSeconds', counters.buffered - (previous?.buffered ?? 0), 1_000),
    },
  };
}
