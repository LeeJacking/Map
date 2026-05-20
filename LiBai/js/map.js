(function () {
    const GEOJSON_URLS = [
        'https://geo.datav.aliyun.com/areas/bound/100000_full.json',
        'https://geo.datav.aliyun.com/areas/bound/100000.json'
    ];

    const dom = {
        chart: document.getElementById('main'),
        yearRange: document.getElementById('year-range'),
        yearLabel: document.getElementById('year-label'),
        playBtn: document.getElementById('play-btn'),
        resetBtn: document.getElementById('reset-btn'),
        legend: document.getElementById('legend'),
        stageList: document.getElementById('stage-list'),
        focusCard: document.getElementById('focus-card'),
        routeCard: document.getElementById('route-card'),
        visiblePlaceCount: document.getElementById('visible-place-count'),
        visibleRouteCount: document.getElementById('visible-route-count'),
        currentStageName: document.getElementById('current-stage-name'),
        statusNote: document.getElementById('status-note')
    };

    const state = {
        chart: null,
        stages: [],
        places: [],
        routes: [],
        currentYear: 762,
        selectedPlaceName: null,
        autoplayTimer: null
    };

    if (window.location.protocol === 'file:') {
        renderError('请通过静态服务器访问本项目，否则浏览器可能拦截数据文件读取。');
        return;
    }

    if (!window.echarts || !dom.chart) {
        renderError('ECharts 未能加载，无法初始化地图。');
        return;
    }

    init().catch(function (error) {
        renderError(error.message || '地图初始化失败，请检查网络或数据文件。');
    });

    async function init() {
        const [data, geoJson] = await Promise.all([
            fetchJson('data/libai-data.json'),
            fetchWithFallback(GEOJSON_URLS)
        ]);

        prepareData(data);
        echarts.registerMap('china', geoJson);
        state.chart = echarts.init(dom.chart, null, { renderer: 'canvas' });

        renderLegend();
        renderStageList();
        bindEvents();
        updateView(state.currentYear);

        window.addEventListener('resize', function () {
            if (state.chart) {
                state.chart.resize();
            }
        });
    }

    async function fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error('数据文件加载失败。');
        }
        return response.json();
    }

    async function fetchWithFallback(urls) {
        let lastError = null;
        for (const url of urls) {
            try {
                const response = await fetch(url);
                if (!response.ok) {
                    throw new Error(url + ' 响应异常');
                }
                return response.json();
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError || new Error('底图数据加载失败。');
    }

    function prepareData(data) {
        state.stages = data.stages || [];
        state.places = (data.places || []).slice().sort(function (left, right) {
            return left.year - right.year;
        });

        const placeMap = new Map();
        state.places.forEach(function (place) {
            place.value = [place.lon, place.lat, place.year];
            placeMap.set(place.name, place);
        });

        state.routes = (data.routes || []).map(function (route) {
            const fromPlace = placeMap.get(route.from);
            const toPlace = placeMap.get(route.to);
            if (!fromPlace || !toPlace) {
                throw new Error('路线数据中存在未定义地点：' + route.from + ' -> ' + route.to);
            }
            return Object.assign({}, route, {
                fromPlace: fromPlace,
                toPlace: toPlace,
                coords: [
                    [fromPlace.lon, fromPlace.lat],
                    [toPlace.lon, toPlace.lat]
                ]
            });
        }).sort(function (left, right) {
            return left.year - right.year;
        });

        const startYear = data.timeline && data.timeline.start ? data.timeline.start : state.places[0].year;
        const endYear = data.timeline && data.timeline.end ? data.timeline.end : state.places[state.places.length - 1].year;
        state.currentYear = endYear;
        dom.yearRange.min = String(startYear);
        dom.yearRange.max = String(endYear);
        dom.yearRange.value = String(endYear);
        dom.yearLabel.textContent = endYear + '年';
        state.selectedPlaceName = state.places[state.places.length - 1].name;
    }

    function bindEvents() {
        dom.yearRange.addEventListener('input', function (event) {
            stopAutoplay();
            updateView(Number(event.target.value));
        });

        dom.resetBtn.addEventListener('click', function () {
            stopAutoplay();
            updateView(Number(dom.yearRange.max));
        });

        dom.playBtn.addEventListener('click', function () {
            if (state.autoplayTimer) {
                stopAutoplay();
                return;
            }

            dom.playBtn.textContent = '暂停播放';
            if (Number(dom.yearRange.value) >= Number(dom.yearRange.max)) {
                updateView(Number(dom.yearRange.min));
            }

            state.autoplayTimer = window.setInterval(function () {
                const nextYear = Number(dom.yearRange.value) + 1;
                if (nextYear > Number(dom.yearRange.max)) {
                    stopAutoplay();
                    return;
                }
                updateView(nextYear);
            }, 1300);
        });

        state.chart.on('click', function (params) {
            if (params.seriesType === 'scatter' || params.seriesType === 'effectScatter') {
                state.selectedPlaceName = params.data.name;
                updateView(state.currentYear);
            }
            if (params.seriesType === 'lines') {
                renderRouteCard(params.data);
            }
        });

        state.chart.on('mouseover', function (params) {
            if (params.seriesType === 'scatter' || params.seriesType === 'effectScatter') {
                renderFocusCard(params.data);
            }
            if (params.seriesType === 'lines') {
                renderRouteCard(params.data);
            }
        });
    }

    function stopAutoplay() {
        if (state.autoplayTimer) {
            window.clearInterval(state.autoplayTimer);
            state.autoplayTimer = null;
        }
        dom.playBtn.textContent = '自动播放';
    }

    function updateView(year) {
        state.currentYear = year;
        dom.yearRange.value = String(year);
        dom.yearLabel.textContent = year + '年';

        const visiblePlaces = state.places.filter(function (place) {
            return place.year <= year;
        });
        const visibleRoutes = state.routes.filter(function (route) {
            return route.year <= year;
        });
        const selectedPlace = resolveSelectedPlace(visiblePlaces);
        const latestRoute = visibleRoutes.length ? visibleRoutes[visibleRoutes.length - 1] : null;
        const currentStage = selectedPlace ? selectedPlace.stage : '全程';

        renderChart(visiblePlaces, visibleRoutes, selectedPlace);
        renderStageList(year);
        renderFocusCard(selectedPlace);
        renderRouteCard(latestRoute);

        dom.visiblePlaceCount.textContent = String(visiblePlaces.length);
        dom.visibleRouteCount.textContent = String(visibleRoutes.length);
        dom.currentStageName.textContent = currentStage;
        dom.statusNote.textContent = '当前时间定位在 ' + year + ' 年，已高亮对应年份之前的足迹与路线。';
    }

    function resolveSelectedPlace(visiblePlaces) {
        const matched = visiblePlaces.find(function (place) {
            return place.name === state.selectedPlaceName;
        });
        if (matched) {
            return matched;
        }
        const fallback = visiblePlaces[visiblePlaces.length - 1] || null;
        state.selectedPlaceName = fallback ? fallback.name : null;
        return fallback;
    }

    function renderChart(visiblePlaces, visibleRoutes, selectedPlace) {
        const highlighted = selectedPlace ? [selectedPlace] : [];
        const option = {
            backgroundColor: 'transparent',
            animationDuration: 600,
            tooltip: {
                trigger: 'item',
                backgroundColor: 'rgba(29, 35, 48, 0.94)',
                borderWidth: 0,
                padding: 14,
                textStyle: {
                    color: '#f7f3eb',
                    fontFamily: 'Noto Serif SC, Source Han Serif SC, serif',
                    lineHeight: 22
                },
                formatter: function (params) {
                    if (params.seriesType === 'lines') {
                        return [
                            '<strong>' + params.data.title + '</strong>',
                            params.data.yearLabel + ' · ' + params.data.stage,
                            params.data.from + ' → ' + params.data.to
                        ].join('<br>');
                    }

                    return [
                        '<strong>' + params.data.name + '</strong>',
                        params.data.yearLabel + ' · ' + params.data.stage,
                        params.data.desc,
                        '诗句：' + params.data.quote
                    ].join('<br>');
                }
            },
            geo: {
                map: 'china',
                roam: true,
                zoom: 1.13,
                center: [105.4, 34.4],
                scaleLimit: {
                    min: 1,
                    max: 8
                },
                label: {
                    show: false
                },
                itemStyle: {
                    areaColor: '#f4ecdf',
                    borderColor: '#fffdfa',
                    borderWidth: 1.1,
                    shadowColor: 'rgba(0, 0, 0, 0.04)',
                    shadowBlur: 12
                },
                emphasis: {
                    itemStyle: {
                        areaColor: '#e9dcc7'
                    }
                }
            },
            series: [
                {
                    name: 'routes',
                    type: 'lines',
                    coordinateSystem: 'geo',
                    zlevel: 2,
                    effect: {
                        show: true,
                        period: 4,
                        trailLength: 0.15,
                        symbol: 'arrow',
                        symbolSize: 8,
                        color: '#ffffff'
                    },
                    symbol: ['none', 'arrow'],
                    symbolSize: 9,
                    lineStyle: {
                        width: 2.6,
                        curveness: 0.18,
                        opacity: 0.92
                    },
                    data: visibleRoutes.map(function (route) {
                        return {
                            from: route.from,
                            to: route.to,
                            title: route.title,
                            stage: route.stage,
                            yearLabel: route.yearLabel,
                            coords: route.coords,
                            lineStyle: {
                                color: route.color,
                                width: 2.6,
                                opacity: 0.88
                            }
                        };
                    })
                },
                {
                    name: 'selected-place',
                    type: 'effectScatter',
                    coordinateSystem: 'geo',
                    rippleEffect: {
                        scale: 4,
                        brushType: 'stroke'
                    },
                    symbolSize: 20,
                    itemStyle: {
                        color: '#f8d46c',
                        shadowBlur: 18,
                        shadowColor: 'rgba(211, 161, 74, 0.6)'
                    },
                    tooltip: {
                        show: true
                    },
                    data: highlighted
                },
                {
                    name: 'places',
                    type: 'scatter',
                    coordinateSystem: 'geo',
                    zlevel: 3,
                    symbolSize: function (value) {
                        return value[2] >= 742 ? 15 : 13;
                    },
                    itemStyle: {
                        color: '#7d4eb4',
                        borderColor: '#fff6ff',
                        borderWidth: 1.2,
                        shadowBlur: 14,
                        shadowColor: 'rgba(125, 78, 180, 0.35)'
                    },
                    emphasis: {
                        scale: 1.15,
                        itemStyle: {
                            color: '#995ee0'
                        }
                    },
                    data: visiblePlaces
                }
            ]
        };

        state.chart.setOption(option, true);
    }

    function renderLegend() {
        dom.legend.innerHTML = state.stages.map(function (stage) {
            return [
                '<span class="legend-item">',
                '<span class="legend-swatch" style="background:', stage.color, '"></span>',
                stage.name,
                '</span>'
            ].join('');
        }).join('');
    }

    function renderStageList(currentYear) {
        const totalPlaces = state.places.length || 1;
        dom.stageList.innerHTML = state.stages.map(function (stage) {
            const visibleCount = state.places.filter(function (place) {
                return place.stage === stage.name && place.year <= (currentYear || state.currentYear);
            }).length;
            const totalCount = state.places.filter(function (place) {
                return place.stage === stage.name;
            }).length;
            const progress = totalCount ? Math.round((visibleCount / totalCount) * 100) : 0;
            return [
                '<li class="stage-item">',
                '<strong>', stage.name, '</strong>',
                '<div class="stage-meta">',
                stage.summary,
                '<br>已点亮 ', String(visibleCount), '/', String(totalCount), ' 个地点，占全图 ', String(Math.round((totalCount / totalPlaces) * 100)), '%。',
                '</div>',
                '<div class="stage-progress"><span style="width:', String(progress), '%; background:', stage.color, '"></span></div>',
                '</li>'
            ].join('');
        }).join('');
    }

    function renderFocusCard(place) {
        if (!place) {
            dom.focusCard.innerHTML = '<h3>暂无地点</h3><p class="focus-meta">当前年份尚未匹配到地点信息。</p>';
            return;
        }

        dom.focusCard.innerHTML = [
            '<h3>', place.name, '</h3>',
            '<p class="focus-meta">', place.yearLabel, ' · ', place.stage, '</p>',
            '<p class="focus-meta">', place.desc, '</p>',
            '<p class="focus-quote">“', place.quote, '”</p>',
            '<div class="focus-tags">',
            (place.tags || []).map(function (tag) {
                return '<span>' + tag + '</span>';
            }).join(''),
            '</div>'
        ].join('');
    }

    function renderRouteCard(route) {
        if (!route) {
            dom.routeCard.innerHTML = '<p>当前年份之前尚未形成路线，拖动时间轴继续查看。</p>';
            return;
        }

        dom.routeCard.innerHTML = [
            '<p><strong>', route.title, '</strong></p>',
            '<p>', route.yearLabel, ' · ', route.stage, '</p>',
            '<p>', route.from, ' → ', route.to, '</p>'
        ].join('');
    }

    function renderError(message) {
        if (dom.chart) {
            dom.chart.innerHTML = '<div class="error-card"><div><strong>无法加载地图</strong><br>' + message + '</div></div>';
        }
        if (dom.statusNote) {
            dom.statusNote.textContent = message;
        }
    }
})();