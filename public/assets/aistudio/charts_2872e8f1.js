/* ==========================================================================
   SmartHR Manager — Accessible Editorial SVG Charts
   ========================================================================== */

window.HRCharts = {
  // 5-Axis Radar Chart for Employee Performance Competencies
  renderRadarChart(competencies) {
    const axes = [
      { key: 'quality', label: 'คุณภาพงาน' },
      { key: 'teamwork', label: 'การทำงานร่วมกัน' },
      { key: 'leadership', label: 'ภาวะผู้นำ' },
      { key: 'innovation', label: 'คิดวิเคราะห์' },
      { key: 'punctuality', label: 'วินัยและความรับผิดชอบ' }
    ];

    const cx = 160;
    const cy = 142;
    const maxR = 90;
    const levels = [25, 50, 75, 100];

    const pointAt = (idx, valuePct) => {
      const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
      const r = (valuePct / 100) * maxR;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    };

    const gridPolygons = levels.map((lvl) => {
      const pts = axes.map((_, i) => pointAt(i, lvl).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="#E0DDD4" stroke-width="1" />`;
    }).join('');

    const axisLines = axes.map((axis, i) => {
      const [x, y] = pointAt(i, 100);
      const [lx, ly] = pointAt(i, 123);
      const val = competencies[axis.key] || 80;
      return `
        <line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#CBC7BC" stroke-width="1" />
        <text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" fill="#3B423E" font-size="11.5" font-weight="600">${axis.label} (${val}%)</text>
      `;
    }).join('');

    const dataPoints = axes.map((axis, i) => pointAt(i, competencies[axis.key] || 80));
    const dataPoly = dataPoints.map((p) => p.join(',')).join(' ');
    const dots = dataPoints.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#1B4D3E" stroke="#ffffff" stroke-width="1.8" />`).join('');

    return `
      <svg viewBox="0 0 320 285" width="100%" height="265" role="img" aria-label="กราฟเรดาร์แสดงคะแนนสมรรถนะ 5 ด้าน">
        ${gridPolygons}
        ${axisLines}
        <polygon points="${dataPoly}" fill="rgba(27, 77, 62, 0.16)" stroke="#1B4D3E" stroke-width="2.2" />
        ${dots}
      </svg>
    `;
  },

  // Weekly Attendance & WFH Bar Chart
  renderWeeklyAttendanceChart() {
    const days = [
      { label: 'จันทร์', office: 184, wfh: 44, leave: 15 },
      { label: 'อังคาร', office: 192, wfh: 38, leave: 13 },
      { label: 'พุธ', office: 178, wfh: 52, leave: 14 },
      { label: 'พฤหัสบดี', office: 189, wfh: 41, leave: 13 },
      { label: 'ศุกร์ (วันนี้)', office: 187, wfh: 42, leave: 14 }
    ];

    const barsHtml = days.map((d) => {
      const total = 248;
      const officePct = Math.round((d.office / total) * 100);
      const wfhPct = Math.round((d.wfh / total) * 100);
      const leavePct = Math.round((d.leave / total) * 100);
      return `
        <div style="margin-bottom: 13px;">
          <div style="display:flex; justify-content:space-between; font-size:13px; margin-bottom:5px;">
            <strong style="color:#181C1A;">${d.label}</strong>
            <span style="color:#5F6762; font-size:12.5px;">สำนักงาน ${d.office} • WFH ${d.wfh} • ลา ${d.leave} คน</span>
          </div>
          <div style="display:flex; height:10px; border-radius:4px; overflow:hidden; background:#E6E4DC;" role="img" aria-label="${d.label} เข้าออฟฟิศ ${d.office} คน WFH ${d.wfh} คน ลา ${d.leave} คน">
            <div style="width:${officePct}%; background:#1B4D3E;" title="สำนักงาน ${d.office} คน"></div>
            <div style="width:${wfhPct}%; background:#5F8D7E;" title="Work From Home ${d.wfh} คน"></div>
            <div style="width:${leavePct}%; background:#C27838;" title="ลางาน ${d.leave} คน"></div>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div>
        ${barsHtml}
        <div style="display:flex; gap:16px; flex-wrap:wrap; margin-top:14px; font-size:12px; color:#5F6762;">
          <span style="display:inline-flex; align-items:center; gap:6px;"><i style="width:10px;height:10px;border-radius:2px;background:#1B4D3E;display:inline-block;"></i> สำนักงานใหญ่</span>
          <span style="display:inline-flex; align-items:center; gap:6px;"><i style="width:10px;height:10px;border-radius:2px;background:#5F8D7E;display:inline-block;"></i> Work From Home</span>
          <span style="display:inline-flex; align-items:center; gap:6px;"><i style="width:10px;height:10px;border-radius:2px;background:#C27838;display:inline-block;"></i> อนุมัติการลา</span>
        </div>
      </div>
    `;
  },

  // Donut Chart SVG for Workforce Status or Grade Distribution
  renderDonutChart(segments, centerTop, centerBottom) {
    const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
    const r = 56;
    const c = 2 * Math.PI * r;
    let offset = 0;

    const circles = segments.map((seg) => {
      const len = (seg.value / total) * c;
      const svgSeg = `<circle cx="75" cy="75" r="${r}" fill="transparent" stroke="${seg.color}" stroke-width="16" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 75 75)" />`;
      offset += len;
      return svgSeg;
    }).join('');

    const legend = segments.map((seg) => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:13px; margin-bottom:7px;">
        <span style="display:inline-flex; align-items:center; gap:8px; color:#3B423E;">
          <i style="width:9px; height:9px; border-radius:2px; background:${seg.color}; display:inline-block;"></i>
          ${seg.label}
        </span>
        <strong style="color:#181C1A;">${seg.value} ${seg.unit || 'คน'}</strong>
      </div>
    `).join('');

    return `
      <div style="display:flex; align-items:center; gap:20px; flex-wrap:wrap;">
        <svg width="146" height="146" viewBox="0 0 150 150" role="img" aria-label="${centerTop} ${centerBottom}">
          <circle cx="75" cy="75" r="${r}" fill="transparent" stroke="#ECEAE3" stroke-width="16" />
          ${circles}
          <text x="75" y="71" text-anchor="middle" font-size="19" font-weight="700" fill="#181C1A">${centerTop}</text>
          <text x="75" y="89" text-anchor="middle" font-size="11" fill="#5F6762">${centerBottom}</text>
        </svg>
        <div style="flex:1; min-width:170px;">
          ${legend}
        </div>
      </div>
    `;
  }
};
