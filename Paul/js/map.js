(function () {
    const WORLD_GEOJSON_URLS = [
        'data/world.geo.json',
        'https://raw.githubusercontent.com/holtzy/D3-graph-gallery/master/DATA/world.geojson',
        'https://raw.githubusercontent.com/johan/world.geo.json/master/countries.geo.json'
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
        currentYear: 67,
        selectedPlaceName: null,
        autoplayTimer: null,
        mapConfig: {
            center: [20, 35],
            zoom: 3,
            scaleLimit: {
                min: 1,
                max: 12
            }
        }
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
            fetchJson('data/paul-data.json'),
            fetchWithFallback(WORLD_GEOJSON_URLS)
        ]);

        prepareData(data);
        echarts.registerMap('world', geoJson);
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
        state.mapConfig = Object.assign({}, state.mapConfig, data.map || {});

        const stageColorMap = new Map();
        state.stages.forEach(function (stage) {
            stageColorMap.set(stage.name, stage.color);
        });

        state.places = (data.places || []).slice().sort(function (left, right) {
            return left.year - right.year;
        }).map(function (place) {
            return Object.assign({}, place, {
                value: [place.lon, place.lat, place.year],
                color: stageColorMap.get(place.stage) || '#2e79a9'
            });
        });

        const placeMap = new Map();
        state.places.forEach(function (place) {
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
        dom.yearLabel.textContent = formatYear(endYear);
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
            }, 1400);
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
        dom.yearLabel.textContent = formatYear(year);
        const isFullJourney = year >= Number(dom.yearRange.max);

        const visiblePlaces = state.places.filter(function (place) {
            return place.year <= year;
        });
        const visibleRoutes = state.routes.filter(function (route) {
            return route.year <= year;
        });
        const selectedPlace = resolveSelectedPlace(visiblePlaces);
        const latestRoute = visibleRoutes.at(-1) || null;
        const currentStage = selectedPlace ? selectedPlace.stage : '全程';

        renderChart(visiblePlaces, visibleRoutes, selectedPlace, isFullJourney);
        renderStageList(year);
        renderFocusCard(selectedPlace);
        renderRouteCard(latestRoute);

        dom.visiblePlaceCount.textContent = String(visiblePlaces.length);
        dom.visibleRouteCount.textContent = String(visibleRoutes.length);
        dom.currentStageName.textContent = currentStage;
        dom.statusNote.textContent = isFullJourney
            ? '当前显示全程轨迹，地图已标注全部事件地点名称，可缩放查看各阶段分布。'
            : '当前时间定位在 ' + formatYear(year) + '，已高亮此前年份对应的地点与路线。';
    }

    function resolveSelectedPlace(visiblePlaces) {
        const matched = visiblePlaces.find(function (place) {
            return place.name === state.selectedPlaceName;
        });
        if (matched) {
            return matched;
        }
        const fallback = visiblePlaces.at(-1) || null;
        state.selectedPlaceName = fallback ? fallback.name : null;
        return fallback;
    }

    function renderChart(visiblePlaces, visibleRoutes, selectedPlace, isFullJourney) {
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
                        '史事线索：' + params.data.quote
                    ].join('<br>');
                }
            },
            geo: {
                map: 'world',
                roam: true,
                zoom: state.mapConfig.zoom,
                center: state.mapConfig.center,
                scaleLimit: state.mapConfig.scaleLimit,
                label: {
                    show: false
                },
                itemStyle: {
                    areaColor: '#ebe2d3',
                    borderColor: '#fff9f0',
                    borderWidth: 0.8,
                    shadowColor: 'rgba(0, 0, 0, 0.03)',
                    shadowBlur: 10
                },
                emphasis: {
                    itemStyle: {
                        areaColor: '#dfd2bc'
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
                        period: 5,
                        trailLength: 0.14,
                        symbol: 'arrow',
                        symbolSize: 8,
                        color: '#ffffff'
                    },
                    symbol: ['none', 'arrow'],
                    symbolSize: 9,
                    lineStyle: {
                        width: 2.4,
                        curveness: 0.14,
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
                                width: 2.5,
                                opacity: 0.9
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
                    symbolSize: function (value, params) {
                        return Math.max(params.data?.symbolSize || 15, 18);
                    },
                    itemStyle: {
                        color: '#f0c65a',
                        shadowBlur: 18,
                        shadowColor: 'rgba(202, 155, 59, 0.58)'
                    },
                    label: {
                        show: !isFullJourney,
                        position: 'top',
                        distance: 10,
                        formatter: function (params) {
                            return params.data.name;
                        },
                        color: '#1d2c36',
                        fontSize: 12,
                        padding: [4, 8],
                        backgroundColor: 'rgba(255, 251, 243, 0.92)',
                        borderColor: 'rgba(68, 54, 35, 0.14)',
                        borderWidth: 1,
                        borderRadius: 999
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
                    symbolSize: function (value, params) {
                        return params.data?.symbolSize || 13;
                    },
                    label: {
                        show: isFullJourney,
                        position: 'right',
                        distance: 8,
                        formatter: function (params) {
                            return params.data.name;
                        },
                        color: '#1d2c36',
                        fontSize: 11,
                        padding: [3, 7],
                        backgroundColor: 'rgba(255, 251, 243, 0.9)',
                        borderColor: 'rgba(68, 54, 35, 0.12)',
                        borderWidth: 1,
                        borderRadius: 999
                    },
                    labelLayout: {
                        hideOverlap: true,
                        moveOverlap: 'shiftY'
                    },
                    itemStyle: {
                        borderColor: '#fff9f0',
                        borderWidth: 1.1,
                        shadowBlur: 12,
                        shadowColor: 'rgba(46, 121, 169, 0.28)'
                    },
                    emphasis: {
                        scale: 1.15,
                        itemStyle: {
                            shadowBlur: 18,
                            shadowColor: 'rgba(208, 111, 77, 0.35)'
                        }
                    },
                    data: visiblePlaces.map(function (place) {
                        return {
                            ...place,
                            itemStyle: {
                                color: place.color,
                                borderColor: '#fff9f0',
                                borderWidth: 1.1
                            }
                        };
                    })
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
            '<p class="focus-quote">史事线索：', place.quote, '</p>',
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

    function formatYear(year) {
        return '公元 ' + year + ' 年';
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