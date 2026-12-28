(() => {
    const datasets = JSON.parse(document.getElementById("dataset").textContent);
    const sheetNames = Object.keys(datasets);
    const sheetSelect = document.getElementById("sheet-select");
    const sourceSelect = document.getElementById("source-select");
    const targetSelect = document.getElementById("target-select");
    const valueSelect = document.getElementById("value-select");
    const plantSelect = document.getElementById("plant-select");
    const materialSelect = document.getElementById("material-select");
    const svgNS = "http://www.w3.org/2000/svg";
    let activeSheet = sheetNames[0];
    let currentSvg = null;
    let renderQueued = false;

    if (sheetNames.length > 1) {
        sheetNames.forEach(name => sheetSelect.add(new Option(name, name)));
        document.getElementById("sheet-field").hidden = false;
        sheetSelect.addEventListener("change", () => {
            activeSheet = sheetSelect.value;
            configureColumns();
            render();
        });
    }

    function rows() {
        return datasets[activeSheet]?.rows || [];
    }

    function columns() {
        return datasets[activeSheet]?.columns || [];
    }

    function numericValue(value) {
        if (typeof value === "number") return Number.isFinite(value) ? value : null;
        if (typeof value !== "string" || !value.trim()) return null;
        const parsed = Number(value.replaceAll(",", "").trim());
        return Number.isFinite(parsed) ? parsed : null;
    }

    function addOptions(select, values, preferred) {
        select.replaceChildren();
        values.forEach(value => select.add(new Option(value, value)));
        if (values.includes(preferred)) select.value = preferred;
    }

    function configureColumns() {
        const fields = columns();
        const numericFields = fields.filter(field =>
            rows().some(row => numericValue(row[field]) !== null)
        );
        const source = fields.find(field => field.toLowerCase() === "source") || fields[0];
        const target = fields.find(field => field.toLowerCase() === "target") || fields[1] || fields[0];
        const value = numericFields.find(field => field.toLowerCase() === "value") || numericFields[0];
        addOptions(sourceSelect, fields, source);
        addOptions(targetSelect, fields, target);
        addOptions(valueSelect, numericFields, value);

        const hasPlant = fields.includes("Plant");
        const hasMaterial = fields.includes("Material");
        document.getElementById("plant-field").hidden = !hasPlant;
        document.getElementById("plant-card").hidden = !hasPlant;
        document.getElementById("material-field").hidden = !hasMaterial;
        document.getElementById("material-card").hidden = !hasMaterial;
        populateFilter(plantSelect, "Plant", "All plants");
        populateFilter(materialSelect, "Material", "All materials");
        renderTable();
    }

    function populateFilter(select, field, allLabel) {
        const previous = select.value;
        select.replaceChildren(new Option(allLabel, ""));
        const values = [...new Set(rows().map(row => row[field]).filter(value =>
            value !== null && value !== undefined && String(value).trim() !== ""
        ).map(String))].sort((a, b) => a.localeCompare(b));
        values.forEach(value => select.add(new Option(value, value)));
        if (values.includes(previous)) select.value = previous;
    }

    function renderTable() {
        const container = document.getElementById("table-preview");
        container.replaceChildren();
        const fields = columns();
        const sample = rows().slice(0, 100);
        if (!fields.length) {
            container.textContent = "This worksheet has no columns to preview.";
            return;
        }
        const table = document.createElement("table");
        const head = table.createTHead().insertRow();
        fields.forEach(field => {
            const cell = document.createElement("th");
            cell.textContent = field;
            head.appendChild(cell);
        });
        const body = table.createTBody();
        sample.forEach(row => {
            const line = body.insertRow();
            fields.forEach(field => {
                const cell = line.insertCell();
                cell.textContent = row[field] === null || row[field] === undefined ? "" : String(row[field]);
            });
        });
        container.appendChild(table);
    }

    function makeSvgElement(tag, attributes = {}) {
        const element = document.createElementNS(svgNS, tag);
        Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
        return element;
    }

    function showEmpty(container, message) {
        container.replaceChildren();
        const note = document.createElement("div");
        note.className = "empty-chart";
        note.textContent = message;
        container.appendChild(note);
    }

    function renderChart(container, inputRows, height) {
        const sourceField = sourceSelect.value;
        const targetField = targetSelect.value;
        const valueField = valueSelect.value;
        const linksByPair = new Map();
        inputRows.forEach(row => {
            const source = row[sourceField];
            const target = row[targetField];
            const value = numericValue(row[valueField]);
            if (source === null || source === undefined || target === null ||
                target === undefined || value === null || value <= 0 ||
                String(source) === String(target)) return;
            const key = JSON.stringify([String(source), String(target)]);
            linksByPair.set(key, (linksByPair.get(key) || 0) + value);
        });

        const links = [...linksByPair.entries()].map(([key, value]) => {
            const [source, target] = JSON.parse(key);
            return { source, target, value };
        });
        if (!links.length) {
            showEmpty(container, "No positive flows found for these columns and filters.");
            return null;
        }

        const nodeNames = [...new Set(links.flatMap(link => [link.source, link.target]))];
        const nodeIndexes = new Map(nodeNames.map((name, index) => [name, index]));
        const adjacency = nodeNames.map(() => []);
        links.forEach(link => adjacency[nodeIndexes.get(link.source)].push(nodeIndexes.get(link.target)));
        const visited = new Uint8Array(nodeNames.length);
        const postorder = [];
        nodeNames.forEach((_, root) => {
            if (visited[root]) return;
            visited[root] = 1;
            const stack = [{ index: root, next: 0 }];
            while (stack.length) {
                const current = stack[stack.length - 1];
                const targets = adjacency[current.index];
                if (current.next < targets.length) {
                    const target = targets[current.next++];
                    if (!visited[target]) {
                        visited[target] = 1;
                        stack.push({ index: target, next: 0 });
                    }
                } else {
                    postorder.push(current.index);
                    stack.pop();
                }
            }
        });
        const columns = new Map(postorder.reverse().map((nodeIndex, column) => [nodeIndex, column]));
        const graphData = {
            nodes: nodeNames.map((name, index) => ({ name, col: columns.get(index) })),
            links: links.map(link => ({
                source: link.source,
                target: link.target,
                value: link.value
            }))
        };
        const width = Math.max(container.clientWidth, 580);
        const margin = { top: 16, right: 128, bottom: 16, left: 128 };
        try {
            const color = d3.scaleOrdinal(d3.schemeTableau10);
            const graph = d3.sankeyCircular()
                .nodeId(node => node.name)
                .nodeWidth(12)
                .nodePadding(16)
                .circularLinkGap(4)
                .sortNodes("col")
                .extent([[margin.left, margin.top], [width - margin.right, height - margin.bottom]])(graphData);
            const svg = makeSvgElement("svg", {
                viewBox: `0 0 ${width} ${height}`,
                role: "img",
                "aria-label": "Sankey flow diagram"
            });
            const linkGroup = makeSvgElement("g", { fill: "none" });
            graph.links.forEach(link => {
                const path = makeSvgElement("path", {
                    class: link.circular ? "link circular-link" : "link",
                    d: link.path,
                    stroke: link.circular ? "#e9a365" : color(link.source.name),
                    "stroke-width": Math.max(1, link.width),
                    "stroke-opacity": link.circular ? ".72" : ".38"
                });
                const title = makeSvgElement("title");
                title.textContent = `${link.source.name} → ${link.target.name}: ${link.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}${link.circular ? " (circular flow)" : ""}`;
                path.appendChild(title);
                linkGroup.appendChild(path);
            });
            svg.appendChild(linkGroup);

            const nodeGroup = makeSvgElement("g");
            graph.nodes.forEach(node => {
                const group = makeSvgElement("g");
                const rect = makeSvgElement("rect", {
                    x: node.x0,
                    y: node.y0,
                    width: node.x1 - node.x0,
                    height: Math.max(1, node.y1 - node.y0),
                    rx: 2,
                    fill: color(node.name)
                });
                const title = makeSvgElement("title");
                title.textContent = `${node.name}: ${node.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
                rect.appendChild(title);
                group.appendChild(rect);

                const onLeft = node.x0 < width / 2;
                const text = makeSvgElement("text", {
                    class: "node-label",
                    x: onLeft ? node.x1 + 8 : node.x0 - 8,
                    y: (node.y0 + node.y1) / 2 - 3,
                    "text-anchor": onLeft ? "start" : "end"
                });
                const label = node.name.length > 22 ? `${node.name.slice(0, 20)}…` : node.name;
                text.textContent = label;
                const valueText = makeSvgElement("tspan", {
                    class: "node-value",
                    x: onLeft ? node.x1 + 8 : node.x0 - 8,
                    dy: 13
                });
                valueText.textContent = node.value.toLocaleString(undefined, { maximumFractionDigits: 2 });
                text.appendChild(valueText);
                group.appendChild(text);
                nodeGroup.appendChild(group);
            });
            svg.appendChild(nodeGroup);
            container.replaceChildren(svg);
            return { svg, links: graph.links };
        } catch (error) {
            console.error("Could not lay out the Sankey diagram:", error);
            showEmpty(container, "This diagram could not be arranged. Check the selected columns and flow values.");
            return null;
        }
    }

    function render() {
        const overviewRows = rows();
        const overall = renderChart(document.getElementById("overall-chart"), overviewRows, 360);
        currentSvg = overall?.svg || null;
        const summary = document.getElementById("flow-summary");
        summary.textContent = overall
            ? `${overall.links.length.toLocaleString()} connections · ${new Set(overall.links.flatMap(link => [link.source.name, link.target.name])).size.toLocaleString()} nodes`
            : "No flow data to display.";
        document.getElementById("download-svg").disabled = !currentSvg;

        if (columns().includes("Plant")) {
            const selectedPlant = plantSelect.value;
            if (selectedPlant) {
                const plantRows = overviewRows.filter(row => String(row.Plant) === selectedPlant);
                renderChart(document.getElementById("plant-chart"), plantRows, 290);
            } else {
                showEmpty(document.getElementById("plant-chart"), "Choose a plant above to show its filtered flow.");
            }
        }
        if (columns().includes("Material")) {
            const selectedMaterial = materialSelect.value;
            if (selectedMaterial) {
                const materialRows = overviewRows.filter(row => String(row.Material) === selectedMaterial);
                renderChart(document.getElementById("material-chart"), materialRows, 290);
            } else {
                showEmpty(document.getElementById("material-chart"), "Choose a material above to show its filtered flow.");
            }
        }
    }

    [sourceSelect, targetSelect, valueSelect, plantSelect, materialSelect].forEach(select =>
        select.addEventListener("change", render)
    );
    document.getElementById("download-svg").addEventListener("click", () => {
        if (!currentSvg) return;
        const serialized = new XMLSerializer().serializeToString(currentSvg);
        const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "sankey-diagram.svg";
        link.click();
        URL.revokeObjectURL(link.href);
    });
    window.addEventListener("resize", () => {
        if (renderQueued) return;
        renderQueued = true;
        window.requestAnimationFrame(() => {
            renderQueued = false;
            render();
        });
    });

    configureColumns();
    render();
})();
