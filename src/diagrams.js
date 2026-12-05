/* Interactive Flowcharts, Level-0 & Level-1 Data Flow Diagrams (DFD), and 6-Service Visual Blueprints */
window.AISDiagrams = (() => {
  const NODE_DETAILS = {
    'ent-partner': {
      title: 'External Entity: B2B Partners / Customers / IoT Devices',
      role: 'Originates REST/GraphQL API calls, EDI X12/AS2 orders, and MQTT/Kafka telemetry.',
      specs: ['Protocols: HTTPS TLS 1.2+, mTLS, AS2, SFTP, MQTT v5, AMQP-WS', 'Security: OAuth2 JWT, X.509 Client Certs, Front Door WAF'],
      tip: 'Never expose internal Logic Apps SAS URLs or Service Bus directly to external partners—always terminate at APIM or Event Grid Namespaces.'
    },
    'ent-erp': {
      title: 'External Entity: On-Premises ERP / SAP / Legacy SQL',
      role: 'System of record behind corporate firewall reached privately.',
      specs: ['Connectivity: ExpressRoute / VNET Integration, Self-Hosted IR (ADF), OPDG, or Azure Relay Port 443', 'Patterns: Queue-Based Load Leveling & Anti-Corruption Layer'],
      tip: 'Protect legacy ERPs from cloud bursts using Service Bus Queues + concurrency-capped workers.'
    },
    'p-apim': {
      title: 'Process 1.0: Azure API Management (APIM) Edge Gateway',
      role: 'Front-door security, JWT/mTLS validation, rate limiting, caching, and SOAP-to-REST mediation.',
      specs: ['Pipeline: inbound -> backend -> outbound -> on-error', 'v2 Tiers: Basic/Std/Prem v2 + Self-Hosted Gateway + AI Gateway TPM'],
      tip: 'Put <cors> inside <inbound> so 401/429 responses still carry CORS headers.'
    },
    'p-la': {
      title: 'Process 2.0: Azure Logic Apps Standard (Orchestrator)',
      role: 'Stateful & Stateless workflow orchestration, 1,400+ SaaS/B2B connectors, XSLT/Liquid/EDI.',
      specs: ['Timeout: 120s HTTP sync (use Async 202 or Webhook)', 'Try-Catch: Scope_Try + Scope_Catch + result() + Terminate(Failed)'],
      tip: 'Use Stateless workflows for <100ms sync APIs and Stateful workflows for long-running B2B/Saga steps.'
    },
    'p-func': {
      title: 'Process 3.0: Azure Functions / Durable Compute',
      role: 'Event-driven custom code, Durable Sagas, Fan-Out/Fan-In, and high-speed transforms.',
      specs: ['Plans: Flex Consumption (Always Ready + VNET), Elastic Premium, ACA', 'Rule: Orchestrators MUST be deterministic; register HttpClient/SBClient as Singletons!'],
      tip: 'Always pass CancellationToken and use IHttpClientFactory to avoid SNAT port exhaustion.'
    },
    'p-sb': {
      title: 'Data Store D1: Azure Service Bus (Reliable Broker)',
      role: 'Guaranteed at-least-once enterprise queues, Pub/Sub topics, FIFO Sessions, and DLQ.',
      specs: ['Standard: 256 KB, multi-tenant | Premium: 100 MB, VNET, AZ, Geo-DR', 'Ordering: RequiresSession = true + SessionId'],
      tip: 'Watch PrefetchCount vs LockDuration (max 5m) to prevent silent MaxDeliveryCount -> DLQ spikes.'
    },
    'p-eg': {
      title: 'Process 4.0: Azure Event Grid (Reactive Router & MQTT)',
      role: 'Serverless push/pull event routing (CloudEvents v1.0) & MQTT v5 broker at 10M+ events/s.',
      specs: ['Max Event: 1 MB (billed per 64 KB)', 'Push Retry: 24h exponential -> Blob DLQ (must enable!)'],
      tip: 'Use Event Grid Namespaces Pull Delivery when consumers live behind strict firewalls without public webhooks.'
    },
    'p-eh': {
      title: 'Data Store D2: Azure Event Hubs (Streaming Commit Log)',
      role: 'High-throughput partitioned ingestion (1–100+ MB/s), Apache Kafka endpoint (port 9093), Capture.',
      specs: ['1 TU = 1 MB/s in, 2 MB/s out | Retention: 1–7d (Std), 1–90d (Prem/Ded)', 'Rule: Consumers per group <= Partition count'],
      tip: 'Event Hubs has NO native DLQ—write poison events to a Side-DLQ and advance checkpoint.'
    },
    'p-adf': {
      title: 'Process 5.0: Azure Data Factory (Batch ETL/ELT)',
      role: 'High-volume scheduled/event-triggered batch movement (GBs–TBs) & Self-Hosted IR.',
      specs: ['Storage: ADLS Gen2 Parquet/Delta Lake', 'Resilience: 2–4 HA SHIR nodes + Staging + SQL/Delta MERGE'],
      tip: 'Update Watermarks strictly On-Success after MERGE commits.'
    },
    'ds-blob': {
      title: 'Data Store D3: Azure Blob / ADLS Gen2 (Claim-Check & Lakehouse)',
      role: 'Stores >256 KB Claim-Check payloads, Event Hubs Capture Avro, Event Grid DLQ blobs, and SFTP drops.',
      specs: ['Valet Key SAS uploads + Event Grid BlobCreated triggers', 'Filter data.api (PutBlob/FlushWithClose) on ADLS Gen2'],
      tip: 'Never proxy 300 MB files through Functions RAM—issue a short-lived SAS Valet Key.'
    },
    'ds-obs': {
      title: 'Data Store D4: Application Insights, Log Analytics & Key Vault',
      role: 'W3C TraceContext OpenTelemetry waterfalls, Tracked Properties, and Managed Identity secrets.',
      specs: ['Correlate end-to-end via traceparent / Diagnostic-Id', 'Use @Microsoft.KeyVault(...) references + disableLocalAuth: true'],
      tip: 'Alert on DeadletteredMessages > 0, DeliveryFailedEvents, and Event Hubs consumer lag.'
    }
  };

  function getDiagrams() {
    return {
      'decision-flowchart': renderDecisionFlowchart(),
      'dfd-level0': renderDfdLevel0(),
      'dfd-level1': renderDfdLevel1(),
      'service-topologies': renderServiceTopologies()
    };
  }

  function renderDecisionFlowchart() {
    return `
      <svg viewBox="0 0 980 620" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
          <linearGradient id="gBlue" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0369a1"/><stop offset="100%" stop-color="#0284c7"/></linearGradient>
          <linearGradient id="gTeal" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f766e"/><stop offset="100%" stop-color="#0d9488"/></linearGradient>
          <linearGradient id="gPurple" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6d28d9"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient>
          <linearGradient id="gAmber" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#b45309"/><stop offset="100%" stop-color="#d97706"/></linearGradient>
        </defs>
        <rect width="980" height="620" rx="14" fill="#081020" />
        <text x="490" y="34" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="700">Azure Integration Service Decision Flowchart (Click Any Node)</text>

        <!-- Start Node -->
        <rect x="375" y="54" width="230" height="44" rx="22" fill="url(#gBlue)" stroke="#7dd3fc" stroke-width="1.5"/>
        <text x="490" y="81" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Integration Requirement Arrives</text>
        <line x1="490" y1="98" x2="490" y2="128" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>

        <!-- Diamond 1: Sync vs Async -->
        <polygon points="490,130 610,175 490,220 370,175" fill="#172554" stroke="#38bdf8" stroke-width="1.8"/>
        <text x="490" y="172" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">Synchronous API /</text>
        <text x="490" y="187" text-anchor="middle" fill="#93c5fd" font-size="11">Gateway Needed?</text>

        <!-- Left Branch: APIM -->
        <line x1="370" y1="175" x2="195" y2="175" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <text x="285" y="167" text-anchor="middle" fill="#34d399" font-size="11" font-weight="700">YES (REST/SOAP/AI)</text>
        <g class="diag-node" data-node="p-apim">
          <rect x="30" y="142" width="160" height="66" rx="12" fill="url(#gBlue)" stroke="#38bdf8" stroke-width="1.8"/>
          <text x="110" y="170" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Azure APIM</text>
          <text x="110" y="189" text-anchor="middle" fill="#bae6fd" font-size="10.5">JWT • mTLS • Rate Limit</text>
        </g>

        <!-- Down Branch: Batch vs Real-time -->
        <line x1="490" y1="220" x2="490" y2="255" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <text x="540" y="242" fill="#fbbf24" font-size="11" font-weight="700">Async / Orchestration</text>

        <!-- Diamond 2: Orchestration vs Messaging/Event -->
        <polygon points="490,257 625,305 490,353 355,305" fill="#172554" stroke="#38bdf8" stroke-width="1.8"/>
        <text x="490" y="301" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">Workflow / Code /</text>
        <text x="490" y="317" text-anchor="middle" fill="#93c5fd" font-size="11">Bulk ETL?</text>

        <!-- Right Branch: Compute & ETL -->
        <line x1="625" y1="305" x2="725" y2="305" stroke="#38bdf8" stroke-width="2"/>
        <line x1="725" y1="185" x2="725" y2="415" stroke="#38bdf8" stroke-width="2"/>

        <line x1="725" y1="185" x2="765" y2="185" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-la">
          <rect x="770" y="148" width="185" height="72" rx="12" fill="url(#gBlue)" stroke="#60a5fa" stroke-width="1.6"/>
          <text x="862" y="175" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Logic Apps Standard</text>
          <text x="862" y="193" text-anchor="middle" fill="#dbeafe" font-size="10.5">1,400+ Connectors • EDI</text>
          <text x="862" y="208" text-anchor="middle" fill="#dbeafe" font-size="10">SAP / SaaS Visual Flows</text>
        </g>

        <line x1="725" y1="305" x2="765" y2="305" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-func">
          <rect x="770" y="268" width="185" height="72" rx="12" fill="url(#gAmber)" stroke="#fbbf24" stroke-width="1.6"/>
          <text x="862" y="295" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Azure Functions</text>
          <text x="862" y="313" text-anchor="middle" fill="#fef3c7" font-size="10.5">Pro-Code • Durable Sagas</text>
          <text x="862" y="328" text-anchor="middle" fill="#fef3c7" font-size="10">Flex Consumption / ACA</text>
        </g>

        <line x1="725" y1="415" x2="765" y2="415" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-adf">
          <rect x="770" y="378" width="185" height="72" rx="12" fill="#334155" stroke="#94a3b8" stroke-width="1.6"/>
          <text x="862" y="405" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Azure Data Factory</text>
          <text x="862" y="423" text-anchor="middle" fill="#cbd5e1" font-size="10.5">GB/TB Batch ETL • SHIR</text>
          <text x="862" y="438" text-anchor="middle" fill="#cbd5e1" font-size="10">Lakehouse Copy &amp; Merge</text>
        </g>

        <!-- Down Branch: Messaging / Eventing -->
        <line x1="490" y1="353" x2="490" y2="395" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <text x="415" y="378" fill="#34d399" font-size="11" font-weight="700">Decoupling / Events</text>

        <polygon points="490,397 625,445 490,493 355,445" fill="#172554" stroke="#34d399" stroke-width="1.8"/>
        <text x="490" y="441" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">Message, Event,</text>
        <text x="490" y="456" text-anchor="middle" fill="#6ee7b7" font-size="11">or Big-Data Stream?</text>

        <!-- 3 Outputs at bottom -->
        <line x1="355" y1="445" x2="155" y2="445" stroke="#38bdf8" stroke-width="2"/>
        <line x1="155" y1="445" x2="155" y2="510" stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-sb">
          <rect x="40" y="514" width="230" height="82" rx="12" fill="url(#gBlue)" stroke="#38bdf8" stroke-width="1.8"/>
          <text x="155" y="541" text-anchor="middle" fill="#fff" font-size="13.5" font-weight="700">Azure Service Bus</text>
          <text x="155" y="560" text-anchor="middle" fill="#bae6fd" font-size="10.5">High-Value Commands • FIFO Sessions</text>
          <text x="155" y="577" text-anchor="middle" fill="#bae6fd" font-size="10">Transactions • Peek-Lock • Native DLQ</text>
        </g>

        <line x1="490" y1="493" x2="490" y2="510" stroke="#34d399" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-eg">
          <rect x="375" y="514" width="230" height="82" rx="12" fill="url(#gTeal)" stroke="#34d399" stroke-width="1.8"/>
          <text x="490" y="541" text-anchor="middle" fill="#fff" font-size="13.5" font-weight="700">Azure Event Grid</text>
          <text x="490" y="560" text-anchor="middle" fill="#ccfbf1" font-size="10.5">Reactive Facts • Push/Pull • MQTT v5</text>
          <text x="490" y="577" text-anchor="middle" fill="#ccfbf1" font-size="10">CloudEvents 1.0 • Blob/Resource Events</text>
        </g>

        <line x1="625" y1="445" x2="825" y2="445" stroke="#a78bfa" stroke-width="2"/>
        <line x1="825" y1="445" x2="825" y2="510" stroke="#a78bfa" stroke-width="2" marker-end="url(#arrow)"/>
        <g class="diag-node" data-node="p-eh">
          <rect x="710" y="514" width="230" height="82" rx="12" fill="url(#gPurple)" stroke="#c4b5fd" stroke-width="1.8"/>
          <text x="825" y="541" text-anchor="middle" fill="#fff" font-size="13.5" font-weight="700">Azure Event Hubs</text>
          <text x="825" y="560" text-anchor="middle" fill="#ede9fe" font-size="10.5">Millions/sec Telemetry • Kafka :9093</text>
          <text x="825" y="577" text-anchor="middle" fill="#ede9fe" font-size="10">Partitions • Replay • Capture to ADLS</text>
        </g>
      </svg>
    `;
  }

  function renderDfdLevel0() {
    return `
      <svg viewBox="0 0 980 520" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="dfdArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,1 L10,5 L0,9 z" fill="#34d399" />
          </marker>
        </defs>
        <rect width="980" height="520" rx="14" fill="#081020" />
        <text x="490" y="34" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="700">DFD Level 0 (Context Diagram) — Enterprise Azure Integration Hub</text>
        <text x="490" y="55" text-anchor="middle" fill="#94a3b8" font-size="12">Notation: Rectangles = External Entities • Circle/Rounded Process 0 = System Boundary • Arrows = Data Flows</text>

        <!-- External Entities -->
        <g class="diag-node" data-node="ent-partner">
          <rect x="45" y="105" width="210" height="78" rx="4" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
          <text x="150" y="138" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">B2B Partners &amp; Web/Mobile</text>
          <text x="150" y="158" text-anchor="middle" fill="#94a3b8" font-size="11">REST / EDI X12 / AS2 / GraphQL</text>
        </g>

        <g class="diag-node" data-node="ent-partner">
          <rect x="45" y="335" width="210" height="78" rx="4" fill="#1e293b" stroke="#a78bfa" stroke-width="2"/>
          <text x="150" y="368" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">IoT Sensors &amp; Edge Fleet</text>
          <text x="150" y="388" text-anchor="middle" fill="#94a3b8" font-size="11">MQTT v5 / Kafka :9093 / HTTPS</text>
        </g>

        <g class="diag-node" data-node="ent-erp">
          <rect x="725" y="105" width="210" height="78" rx="4" fill="#1e293b" stroke="#fbbf24" stroke-width="2"/>
          <text x="830" y="138" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">On-Prem ERP / SAP / SQL</text>
          <text x="830" y="158" text-anchor="middle" fill="#94a3b8" font-size="11">ExpressRoute • SHIR • Relay :443</text>
        </g>

        <g class="diag-node" data-node="ds-obs">
          <rect x="725" y="335" width="210" height="78" rx="4" fill="#1e293b" stroke="#34d399" stroke-width="2"/>
          <text x="830" y="368" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">Lakehouse &amp; SIEM / SRE</text>
          <text x="830" y="388" text-anchor="middle" fill="#94a3b8" font-size="11">ADLS Parquet • App Insights OTel</text>
        </g>

        <!-- Central Process 0 -->
        <g class="diag-node" data-node="p-apim">
          <circle cx="490" cy="260" r="108" fill="#0c2444" stroke="#38bdf8" stroke-width="3"/>
          <text x="490" y="232" text-anchor="middle" fill="#38bdf8" font-size="13" font-weight="700">PROCESS 0</text>
          <text x="490" y="256" text-anchor="middle" fill="#fff" font-size="15" font-weight="800">Azure Integration</text>
          <text x="490" y="276" text-anchor="middle" fill="#fff" font-size="15" font-weight="800">Services Platform</text>
          <text x="490" y="302" text-anchor="middle" fill="#93c5fd" font-size="11">APIM • Logic Apps • SB • Fn • EG • EH</text>
        </g>

        <!-- Data Flows -->
        <path d="M 255 130 Q 345 145 405 188" fill="none" stroke="#34d399" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="330" y="138" text-anchor="middle" fill="#cbd5e1" font-size="10.5">Orders / API Payloads</text>

        <path d="M 390 212 Q 325 188 255 168" fill="none" stroke="#38bdf8" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="315" y="205" text-anchor="middle" fill="#7dd3fc" font-size="10.5">202 Ack / Webhooks / MDN</text>

        <path d="M 255 370 Q 340 355 402 325" fill="none" stroke="#a78bfa" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="315" y="372" text-anchor="middle" fill="#ddd6fe" font-size="10.5">Telemetry Stream</text>

        <path d="M 580 198 Q 650 155 722 145" fill="none" stroke="#fbbf24" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="650" y="150" text-anchor="middle" fill="#fde68a" font-size="10.5">BAPI / SQL Commands</text>

        <path d="M 725 170 Q 655 190 592 225" fill="none" stroke="#38bdf8" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="665" y="218" text-anchor="middle" fill="#bae6fd" font-size="10.5">ERP CDC / Status</text>

        <path d="M 585 318 Q 655 352 722 368" fill="none" stroke="#34d399" stroke-width="2" marker-end="url(#dfdArr)"/>
        <text x="660" y="325" text-anchor="middle" fill="#6ee7b7" font-size="10.5">Capture Avro + W3C Traces</text>
      </svg>
    `;
  }

  function renderDfdLevel1() {
    return `
      <svg viewBox="0 0 980 650" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="arr1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
            <path d="M0,1 L10,5 L0,9 z" fill="#38bdf8" />
          </marker>
        </defs>
        <rect width="980" height="650" rx="14" fill="#081020" />
        <text x="490" y="32" text-anchor="middle" fill="#f8fafc" font-size="17" font-weight="700">DFD Level 1 — Order-to-Cash &amp; IoT Telemetry End-to-End Data Flows</text>
        <text x="490" y="51" text-anchor="middle" fill="#94a3b8" font-size="11.5">Processes (1.0–5.0) • Open-Ended Data Stores (D1–D4) • External Entities (Click any box)</text>

        <!-- External Entities -->
        <g class="diag-node" data-node="ent-partner">
          <rect x="24" y="90" width="145" height="64" rx="4" fill="#1e293b" stroke="#38bdf8" stroke-width="1.8"/>
          <text x="96" y="118" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">Partner / Client</text>
          <text x="96" y="136" text-anchor="middle" fill="#94a3b8" font-size="10">HTTPS / EDI / SAS</text>
        </g>

        <g class="diag-node" data-node="ent-partner">
          <rect x="24" y="450" width="145" height="64" rx="4" fill="#1e293b" stroke="#a78bfa" stroke-width="1.8"/>
          <text x="96" y="478" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">IoT Fleet / Kafka</text>
          <text x="96" y="496" text-anchor="middle" fill="#94a3b8" font-size="10">MQTT v5 / Port 9093</text>
        </g>

        <g class="diag-node" data-node="ent-erp">
          <rect x="810" y="160" width="146" height="64" rx="4" fill="#1e293b" stroke="#fbbf24" stroke-width="1.8"/>
          <text x="883" y="188" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">On-Prem SAP / SQL</text>
          <text x="883" y="206" text-anchor="middle" fill="#94a3b8" font-size="10">ExpressRoute / SHIR</text>
        </g>

        <!-- Processes (Gane-Sarson rounded boxes with header bar) -->
        <g class="diag-node" data-node="p-apim">
          <rect x="215" y="84" width="155" height="76" rx="14" fill="#0f294a" stroke="#38bdf8" stroke-width="2"/>
          <line x1="215" y1="108" x2="370" y2="108" stroke="#38bdf8" stroke-width="1"/>
          <text x="292" y="100" text-anchor="middle" fill="#7dd3fc" font-size="11" font-weight="700">1.0 API Gateway</text>
          <text x="292" y="129" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">Azure APIM</text>
          <text x="292" y="147" text-anchor="middle" fill="#cbd5e1" font-size="10">JWT • RateLimit • Cache</text>
        </g>

        <g class="diag-node" data-node="p-la">
          <rect x="600" y="84" width="165" height="76" rx="14" fill="#0f294a" stroke="#60a5fa" stroke-width="2"/>
          <line x1="600" y1="108" x2="765" y2="108" stroke="#60a5fa" stroke-width="1"/>
          <text x="682" y="100" text-anchor="middle" fill="#93c5fd" font-size="11" font-weight="700">2.0 Workflow Orch.</text>
          <text x="682" y="129" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">Logic Apps Std</text>
          <text x="682" y="147" text-anchor="middle" fill="#cbd5e1" font-size="10">EDI/XSLT • B2B • SAP</text>
        </g>

        <g class="diag-node" data-node="p-func">
          <rect x="600" y="252" width="165" height="76" rx="14" fill="#3b2608" stroke="#fbbf24" stroke-width="2"/>
          <line x1="600" y1="276" x2="765" y2="276" stroke="#fbbf24" stroke-width="1"/>
          <text x="682" y="268" text-anchor="middle" fill="#fde68a" font-size="11" font-weight="700">3.0 Serverless Compute</text>
          <text x="682" y="297" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">Azure Functions</text>
          <text x="682" y="315" text-anchor="middle" fill="#fef3c7" font-size="10">Durable Saga • Isolated</text>
        </g>

        <g class="diag-node" data-node="p-eg">
          <rect x="215" y="252" width="155" height="76" rx="14" fill="#0b3532" stroke="#34d399" stroke-width="2"/>
          <line x1="215" y1="276" x2="370" y2="276" stroke="#34d399" stroke-width="1"/>
          <text x="292" y="268" text-anchor="middle" fill="#6ee7b7" font-size="11" font-weight="700">4.0 Event Router</text>
          <text x="292" y="297" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">Event Grid</text>
          <text x="292" y="315" text-anchor="middle" fill="#ccfbf1" font-size="10">CloudEvents • MQTT</text>
        </g>

        <g class="diag-node" data-node="p-adf">
          <rect x="600" y="445" width="165" height="76" rx="14" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>
          <line x1="600" y1="469" x2="765" y2="469" stroke="#94a3b8" stroke-width="1"/>
          <text x="682" y="461" text-anchor="middle" fill="#cbd5e1" font-size="11" font-weight="700">5.0 Batch ETL / Stream</text>
          <text x="682" y="490" text-anchor="middle" fill="#fff" font-size="12.5" font-weight="700">ADF / Stream Analytics</text>
          <text x="682" y="508" text-anchor="middle" fill="#cbd5e1" font-size="10">Windowing • Merge</text>
        </g>

        <!-- Data Stores (D1 - D4: Open right-side DFD standard) -->
        <g class="diag-node" data-node="p-sb">
          <path d="M 415 170 L 560 170 M 415 224 L 560 224 M 415 170 L 415 224" stroke="#38bdf8" stroke-width="2" fill="#0a1930"/>
          <rect x="415" y="170" width="145" height="54" fill="#0a1930" opacity="0.85"/>
          <line x1="415" y1="170" x2="560" y2="170" stroke="#38bdf8" stroke-width="2"/>
          <line x1="415" y1="224" x2="560" y2="224" stroke="#38bdf8" stroke-width="2"/>
          <line x1="415" y1="170" x2="415" y2="224" stroke="#38bdf8" stroke-width="2"/>
          <text x="488" y="191" text-anchor="middle" fill="#7dd3fc" font-size="11" font-weight="700">D1: Service Bus</text>
          <text x="488" y="210" text-anchor="middle" fill="#cbd5e1" font-size="10">Sessions • DLQ • Topics</text>
        </g>

        <g class="diag-node" data-node="ds-blob">
          <rect x="415" y="340" width="145" height="54" fill="#0a1930" opacity="0.85"/>
          <line x1="415" y1="340" x2="560" y2="340" stroke="#34d399" stroke-width="2"/>
          <line x1="415" y1="394" x2="560" y2="394" stroke="#34d399" stroke-width="2"/>
          <line x1="415" y1="340" x2="415" y2="394" stroke="#34d399" stroke-width="2"/>
          <text x="488" y="361" text-anchor="middle" fill="#6ee7b7" font-size="11" font-weight="700">D3: ADLS / Blob</text>
          <text x="488" y="380" text-anchor="middle" fill="#cbd5e1" font-size="10">Claim-Check • Capture</text>
        </g>

        <g class="diag-node" data-node="p-eh">
          <rect x="215" y="454" width="155" height="56" fill="#1e1038" opacity="0.9"/>
          <line x1="215" y1="454" x2="370" y2="454" stroke="#a78bfa" stroke-width="2"/>
          <line x1="215" y1="510" x2="370" y2="510" stroke="#a78bfa" stroke-width="2"/>
          <line x1="215" y1="454" x2="215" y2="510" stroke="#a78bfa" stroke-width="2"/>
          <text x="292" y="476" text-anchor="middle" fill="#ddd6fe" font-size="11.5" font-weight="700">D2: Event Hubs</text>
          <text x="292" y="495" text-anchor="middle" fill="#cbd5e1" font-size="10">Partitions • Offsets</text>
        </g>

        <g class="diag-node" data-node="ds-obs">
          <rect x="380" y="568" width="240" height="54" fill="#0f2524" opacity="0.9"/>
          <line x1="380" y1="568" x2="620" y2="568" stroke="#10b981" stroke-width="2"/>
          <line x1="380" y1="622" x2="620" y2="622" stroke="#10b981" stroke-width="2"/>
          <line x1="380" y1="568" x2="380" y2="622" stroke="#10b981" stroke-width="2"/>
          <text x="500" y="589" text-anchor="middle" fill="#6ee7b7" font-size="11" font-weight="700">D4: App Insights &amp; Key Vault</text>
          <text x="500" y="608" text-anchor="middle" fill="#cbd5e1" font-size="10">W3C traceparent • CMK • Managed ID</text>
        </g>

        <!-- Data Flow Arrows -->
        <line x1="169" y1="122" x2="213" y2="122" stroke="#38bdf8" stroke-width="2" marker-end="url(#arr1)"/>
        <line x1="370" y1="122" x2="596" y2="122" stroke="#38bdf8" stroke-width="2" marker-end="url(#arr1)"/>
        <text x="485" y="114" text-anchor="middle" fill="#93c5fd" font-size="10">Validated Request</text>

        <line x1="370" y1="145" x2="413" y2="185" stroke="#38bdf8" stroke-width="1.8" marker-end="url(#arr1)"/>
        <line x1="560" y1="196" x2="598" y2="265" stroke="#38bdf8" stroke-width="1.8" marker-end="url(#arr1)"/>
        <text x="598" y="220" text-anchor="middle" fill="#fde68a" font-size="10">Session Msg</text>

        <line x1="600" y1="150" x2="562" y2="180" stroke="#38bdf8" stroke-width="1.8" marker-end="url(#arr1)"/>
        <line x1="765" y1="126" x2="808" y2="174" stroke="#fbbf24" stroke-width="1.8" marker-end="url(#arr1)"/>
        <line x1="765" y1="280" x2="808" y2="216" stroke="#fbbf24" stroke-width="1.8" marker-end="url(#arr1)"/>

        <line x1="169" y1="482" x2="213" y2="482" stroke="#a78bfa" stroke-width="2" marker-end="url(#arr1)"/>
        <line x1="370" y1="482" x2="596" y2="482" stroke="#a78bfa" stroke-width="2" marker-end="url(#arr1)"/>
        <text x="485" y="474" text-anchor="middle" fill="#ddd6fe" font-size="10">Stream Events</text>

        <line x1="330" y1="454" x2="413" y2="380" stroke="#34d399" stroke-width="1.8" marker-end="url(#arr1)"/>
        <text x="392" y="428" text-anchor="middle" fill="#6ee7b7" font-size="10">Capture</text>

        <line x1="413" y1="355" x2="372" y2="305" stroke="#34d399" stroke-width="1.8" marker-end="url(#arr1)"/>
        <text x="398" y="324" text-anchor="middle" fill="#6ee7b7" font-size="10">BlobCreated</text>

        <line x1="370" y1="290" x2="596" y2="290" stroke="#34d399" stroke-width="1.8" marker-end="url(#arr1)"/>
        <text x="485" y="282" text-anchor="middle" fill="#6ee7b7" font-size="10">CloudEvent Push/Pull</text>

        <line x1="682" y1="328" x2="682" y2="442" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arr1)"/>
        <line x1="682" y1="521" x2="622" y2="585" stroke="#10b981" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arr1)"/>
      </svg>
    `;
  }

  function renderServiceTopologies() {
    return `
      <svg viewBox="0 0 980 620" xmlns="http://www.w3.org/2000/svg">
        <rect width="980" height="620" rx="14" fill="#081020" />
        <text x="490" y="34" text-anchor="middle" fill="#f8fafc" font-size="17" font-weight="700">6-Service Architectural Blueprints (Click Any Card for Specs)</text>

        <!-- 6 cards in 3x2 grid -->
        <g class="diag-node" data-node="p-la">
          <rect x="28" y="58" width="295" height="250" rx="12" fill="#0e1b33" stroke="#0078d4" stroke-width="2"/>
          <text x="175" y="86" text-anchor="middle" fill="#38bdf8" font-size="14" font-weight="700">1. Logic Apps Standard</text>
          <rect x="52" y="102" width="246" height="42" rx="8" fill="#172b4d" stroke="#38bdf8"/>
          <text x="175" y="127" text-anchor="middle" fill="#fff" font-size="11.5">Stateful &amp; Stateless Workflows</text>
          <rect x="52" y="156" width="116" height="44" rx="8" fill="#112240" stroke="#60a5fa"/>
          <text x="110" y="182" text-anchor="middle" fill="#bae6fd" font-size="10.5">Built-in / EDI</text>
          <rect x="182" y="156" width="116" height="44" rx="8" fill="#112240" stroke="#60a5fa"/>
          <text x="240" y="182" text-anchor="middle" fill="#bae6fd" font-size="10.5">Scope Try/Catch</text>
          <rect x="52" y="214" width="246" height="72" rx="8" fill="#091526" stroke="#34d399" stroke-dasharray="4 3"/>
          <text x="175" y="242" text-anchor="middle" fill="#6ee7b7" font-size="11">VNET Integration + Private Endpoint</text>
          <text x="175" y="264" text-anchor="middle" fill="#94a3b8" font-size="10">Backing Storage (Azurite / ZRS)</text>
        </g>

        <g class="diag-node" data-node="p-sb">
          <rect x="342" y="58" width="295" height="250" rx="12" fill="#0e1b33" stroke="#00a4ef" stroke-width="2"/>
          <text x="489" y="86" text-anchor="middle" fill="#38bdf8" font-size="14" font-weight="700">2. Azure Service Bus</text>
          <rect x="366" y="102" width="246" height="42" rx="8" fill="#172b4d" stroke="#38bdf8"/>
          <text x="489" y="127" text-anchor="middle" fill="#fff" font-size="11.5">Topic (Correlation/SQL Filter)</text>
          <rect x="366" y="156" width="116" height="44" rx="8" fill="#112240" stroke="#38bdf8"/>
          <text x="424" y="182" text-anchor="middle" fill="#bae6fd" font-size="10.5">FIFO Sessions</text>
          <rect x="496" y="156" width="116" height="44" rx="8" fill="#3b1222" stroke="#fb7185"/>
          <text x="554" y="182" text-anchor="middle" fill="#fecdd3" font-size="10.5">$DeadLetterQueue</text>
          <rect x="366" y="214" width="246" height="72" rx="8" fill="#091526" stroke="#38bdf8" stroke-dasharray="4 3"/>
          <text x="489" y="242" text-anchor="middle" fill="#7dd3fc" font-size="11">Peek-Lock • Duplicate Detection</text>
          <text x="489" y="264" text-anchor="middle" fill="#94a3b8" font-size="10">Premium MU • Zone Redundant • Geo-DR</text>
        </g>

        <g class="diag-node" data-node="p-func">
          <rect x="656" y="58" width="295" height="250" rx="12" fill="#1d1810" stroke="#f59e0b" stroke-width="2"/>
          <text x="803" y="86" text-anchor="middle" fill="#fbbf24" font-size="14" font-weight="700">3. Azure Functions &amp; Durable</text>
          <rect x="680" y="102" width="246" height="42" rx="8" fill="#3b2608" stroke="#fbbf24"/>
          <text x="803" y="127" text-anchor="middle" fill="#fff" font-size="11.5">Orchestrator (Deterministic Replay)</text>
          <rect x="680" y="156" width="76" height="44" rx="8" fill="#291d0a" stroke="#fbbf24"/>
          <text x="718" y="182" text-anchor="middle" fill="#fef3c7" font-size="10">Act 1</text>
          <rect x="765" y="156" width="76" height="44" rx="8" fill="#291d0a" stroke="#fbbf24"/>
          <text x="803" y="182" text-anchor="middle" fill="#fef3c7" font-size="10">Act 2</text>
          <rect x="850" y="156" width="76" height="44" rx="8" fill="#291d0a" stroke="#fbbf24"/>
          <text x="888" y="182" text-anchor="middle" fill="#fef3c7" font-size="10">Act N</text>
          <rect x="680" y="214" width="246" height="72" rx="8" fill="#091526" stroke="#fbbf24" stroke-dasharray="4 3"/>
          <text x="803" y="242" text-anchor="middle" fill="#fde68a" font-size="11">Flex Consumption (Always Ready)</text>
          <text x="803" y="264" text-anchor="middle" fill="#94a3b8" font-size="10">Isolated Worker • Netherite / Storage</text>
        </g>

        <g class="diag-node" data-node="p-eg">
          <rect x="28" y="334" width="295" height="250" rx="12" fill="#092220" stroke="#00b294" stroke-width="2"/>
          <text x="175" y="362" text-anchor="middle" fill="#34d399" font-size="14" font-weight="700">4. Azure Event Grid</text>
          <rect x="52" y="378" width="246" height="42" rx="8" fill="#0d3833" stroke="#34d399"/>
          <text x="175" y="403" text-anchor="middle" fill="#fff" font-size="11.5">System / Custom / Partner / MQTT</text>
          <rect x="52" y="432" width="116" height="44" rx="8" fill="#0b2c28" stroke="#34d399"/>
          <text x="110" y="458" text-anchor="middle" fill="#ccfbf1" font-size="10.5">Push (24h Retry)</text>
          <rect x="182" y="432" width="116" height="44" rx="8" fill="#0b2c28" stroke="#34d399"/>
          <text x="240" y="458" text-anchor="middle" fill="#ccfbf1" font-size="10.5">Pull &amp; MQTT v5</text>
          <rect x="52" y="490" width="246" height="72" rx="8" fill="#091526" stroke="#34d399" stroke-dasharray="4 3"/>
          <text x="175" y="518" text-anchor="middle" fill="#6ee7b7" font-size="11">CloudEvents v1.0 • Advanced Filters</text>
          <text x="175" y="540" text-anchor="middle" fill="#94a3b8" font-size="10">Blob Dead-Letter Container</text>
        </g>

        <g class="diag-node" data-node="p-eh">
          <rect x="342" y="334" width="295" height="250" rx="12" fill="#191030" stroke="#8661c5" stroke-width="2"/>
          <text x="489" y="362" text-anchor="middle" fill="#c4b5fd" font-size="14" font-weight="700">5. Azure Event Hubs</text>
          <rect x="366" y="378" width="246" height="42" rx="8" fill="#2d1957" stroke="#a78bfa"/>
          <text x="489" y="403" text-anchor="middle" fill="#fff" font-size="11.5">Partitions [P0] [P1] [P2] ... [Pn]</text>
          <rect x="366" y="432" width="116" height="44" rx="8" fill="#221242" stroke="#a78bfa"/>
          <text x="424" y="458" text-anchor="middle" fill="#ede9fe" font-size="10.5">Consumer Grps</text>
          <rect x="496" y="432" width="116" height="44" rx="8" fill="#221242" stroke="#a78bfa"/>
          <text x="554" y="458" text-anchor="middle" fill="#ede9fe" font-size="10.5">Kafka :9093</text>
          <rect x="366" y="490" width="246" height="72" rx="8" fill="#091526" stroke="#a78bfa" stroke-dasharray="4 3"/>
          <text x="489" y="518" text-anchor="middle" fill="#ddd6fe" font-size="11">Capture -> ADLS Avro/Parquet</text>
          <text x="489" y="540" text-anchor="middle" fill="#94a3b8" font-size="10">Checkpoints • Schema Registry • TU/PU</text>
        </g>

        <g class="diag-node" data-node="p-apim">
          <rect x="656" y="334" width="295" height="250" rx="12" fill="#1e1320" stroke="#e81123" stroke-width="2"/>
          <text x="803" y="362" text-anchor="middle" fill="#fda4af" font-size="14" font-weight="700">6. APIM, ADF &amp; Hybrid</text>
          <rect x="680" y="378" width="246" height="42" rx="8" fill="#3b1623" stroke="#fb7185"/>
          <text x="803" y="403" text-anchor="middle" fill="#fff" font-size="11.5">APIM v2 + AI Gateway + APIOps</text>
          <rect x="680" y="432" width="116" height="44" rx="8" fill="#2b121c" stroke="#fb7185"/>
          <text x="738" y="458" text-anchor="middle" fill="#ffe4e6" font-size="10.5">ADF + SHIR</text>
          <rect x="809" y="432" width="117" height="44" rx="8" fill="#2b121c" stroke="#fb7185"/>
          <text x="867" y="458" text-anchor="middle" fill="#ffe4e6" font-size="10.5">Relay / StorageQ</text>
          <rect x="680" y="490" width="246" height="72" rx="8" fill="#091526" stroke="#fb7185" stroke-dasharray="4 3"/>
          <text x="803" y="518" text-anchor="middle" fill="#fecdd3" font-size="11">Managed Identity + Key Vault</text>
          <text x="803" y="540" text-anchor="middle" fill="#94a3b8" font-size="10">Zero-Trust Hub-Spoke Private Link</text>
        </g>
      </svg>
    `;
  }

  function bindInspector(container, inspectorEl) {
    container.querySelectorAll('.diag-node').forEach(el => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-node');
        const info = NODE_DETAILS[key];
        if (!info) return;
        inspectorEl.innerHTML = `
          <h3>🔍 ${info.title}</h3>
          <p>${info.role}</p>
          <ul class="gold-list">${info.specs.map(s => `<li>${s}</li>`).join('')}</ul>
          <div class="mental-box"><strong>Interview Tip:</strong> ${info.tip}</div>
        `;
      });
    });
  }

  return { getDiagrams, bindInspector };
})();
