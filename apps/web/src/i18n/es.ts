/**
 * Spanish UI strings (decision D17: English source, Spanish and Brazilian Portuguese translations).
 * The public pages are translated first; any key missing here falls back to English.
 */
import type { MessageKey } from "./en";

export const es: Partial<Record<MessageKey, string>> = {
  "app.tagline": "Ciencia abierta para detectores de rayos cósmicos",
  "nav.signIn": "Iniciar sesión",
  "nav.signUp": "Crear cuenta",
  "nav.signOut": "Cerrar sesión",
  "auth.demo": "Demo",
  "auth.demoHint":
    "Solo con los emuladores locales: entra en una cuenta de prueba, sin correo real.",
  "nav.myStations": "Mis estaciones",
  "nav.account": "Cuenta",
  "nav.notifications": "Notificaciones",
  "nav.notificationsUnread": "Notificaciones ({count} sin leer)",
  "notifications.title": "Notificaciones",
  "notifications.empty": "No hay notificaciones.",
  "notifications.unread": "Nueva",
  "notifications.silence":
    "Un flujo de tu estación dejó de enviar minutos; el último es de {since}.",
  "notifications.openStream": "Abrir el flujo",
  "notifications.integrity":
    "La verificación de integridad del {day} encontró {count} discrepancia(s); mira el registro del job.",
  "notifications.markRead": "Marcar como leída",
  "notifications.delete": "Eliminar",
  "nav.skipToContent": "Saltar al contenido",
  "nav.home": "Inicio",
  "nav.live": "Datos en vivo",
  "nav.detectors": "Detectores",
  "nav.main": "Principal",
  "nav.footer": "Páginas del sitio",
  "nav.network": "Red",
  "nav.otherLanguage": "English",
  "nav.otherLanguageLabel": "View this page in English",
  "notFound.title": "Página no encontrada",
  "notFound.body": "La dirección no corresponde a ninguna página de MuonHub.",
  "notFound.back": "Ir a la página de inicio",
  "crash.title": "No se pudo mostrar esta página",
  "crash.body":
    "La falla es nuestra. Lo que ya estaba guardado está a salvo. Inténtalo de nuevo o ve a la página de inicio.",
  "crash.retry": "Intentar de nuevo",
  "state.loading": "Cargando…",
  "state.retry": "Reintentar",
  "network.station.notPublic": "Esta estación no existe o no es pública.",
  "network.station.detector": "Detector",
  "network.station.detectorOption": "Detector {number} ({type})",
  "network.station.noStreams": "Esta estación todavía no registró nada.",
  "nav.docs": "Ayuda",
  "nav.privacy": "Privacidad",
  "nav.terms": "Términos de uso",
  "livePage.title": "En vivo",
  "livePage.lead":
    "La última hora de las estaciones públicas que están grabando. Se actualiza cada minuto y nadie necesita una cuenta para verla.",
  "livePage.none": "Ninguna estación pública está grabando ahora.",
  "livePage.quiet": "Nada grabado en la última hora.",
  "livePage.rate": "{rate} ± {sigma} eventos por minuto.",
  "livePage.more": "{count} estaciones más en la página de la red",
  "docs.eyebrow": "Ayuda",
  "docs.title": "Cómo usar MuonHub",
  "docs.lead": "Desde crear una cuenta hasta descargar tus datos.",
  "docs.start.title": "Para empezar",
  "docs.start.account.title": "Crea una cuenta",
  "docs.start.account.body": "Con tu correo y una contraseña. Es gratis.",
  "docs.start.station.title": "Crea una estación",
  "docs.start.station.body":
    "El lugar donde está el detector. Tú eliges quién la ve y con cuánta precisión se muestra su ubicación.",
  "docs.start.agent.title": "Instala el agente",
  "docs.start.agent.body":
    "Un programa en la computadora conectada al detector. Graba aunque no haya internet y sube los datos cuando vuelve.",
  "docs.start.look.title": "Mira tus datos",
  "docs.start.look.body":
    "Abre la página del detector: tasa, presión, temperatura, tamaño del pulso y los eventos de los últimos minutos.",
  "docs.faq.title": "Preguntas",
  "docs.faq.gap.title": "¿Por qué hay huecos en la gráfica?",
  "docs.faq.gap.body":
    "Esos minutos no se grabaron completos. MuonHub nunca rellena un hueco ni lo muestra como cero.",
  "docs.faq.muon.title": "¿Cada evento es un muon?",
  "docs.faq.muon.body":
    "No. Un solo detector cuenta cualquier partícula cargada y también radiación de fondo. Dos detectores en coincidencia seleccionan sobre todo muones.",
  "docs.faq.pressure.title": "¿Por qué la tasa cambia con la presión?",
  "docs.faq.pressure.body":
    "Con más aire encima llegan menos partículas al suelo. Las gráficas muestran las cuentas como se grabaron, sin corregir este efecto.",
  "docs.faq.complete.title": "¿Qué es una grabación completa?",
  "docs.faq.complete.body":
    "Cada evento, tal como lo envió el detector, además de la fila por minuto. Se elige en la página del detector.",
  "docs.faq.space.title": "¿Qué pasa si se llena mi espacio?",
  "docs.faq.space.body":
    "Las filas por minuto se siguen subiendo y la grabación completa queda en tu computadora. Puedes convertir grabaciones viejas o conectar tu propio almacenamiento.",
  "docs.faq.leave.title": "¿Puedo llevarme mis datos?",
  "docs.faq.leave.body":
    "Sí. En la página de tu cuenta se descarga todo en un archivo, y cada sesión de grabación se puede descargar aparte.",
  "privacy.eyebrow": "Privacidad",
  "privacy.title": "Qué sabe MuonHub de ti",
  "privacy.lead":
    "Solo lo que necesita para funcionar. Sin publicidad, sin seguimiento de visitas y sin vender nada.",
  "privacy.kept.title": "Qué se guarda",
  "privacy.kept.account.title": "Tu cuenta",
  "privacy.kept.account.body":
    "Correo, nombre de usuario y nombre visible. Los demás miembros de tus estaciones ven tu usuario y tu nombre visible, nunca tu correo.",
  "privacy.kept.station.title": "Tus estaciones",
  "privacy.kept.station.body":
    "La ubicación exacta la ven solo tú y las personas que invitas. En público aparece con la precisión que elijas, o no aparece.",
  "privacy.kept.data.title": "Tus grabaciones",
  "privacy.kept.data.body":
    "Cuentas, presión, temperatura y tamaños de pulso. Son públicas solo si haces pública la estación.",
  "privacy.where.title": "Dónde está",
  "privacy.where.p1":
    "En Firebase, un servicio de Google, en servidores de Estados Unidos. Google también gestiona el inicio de sesión y, como cualquier servidor web, ve la dirección desde la que se conecta tu dispositivo.",
  "privacy.where.p2":
    "Tu navegador guarda tu sesión, el idioma y cómo prefieres las gráficas. MuonHub no usa analítica ni cookies de publicidad.",
  "privacy.where.p3":
    "El mapa viene de OpenFreeMap y los datos de clima espacial de servicios científicos públicos. Tu navegador se los pide directamente, así que también ven su dirección.",
  "privacy.rights.title": "Qué puedes hacer",
  "privacy.rights.p1":
    "Descargar todo desde la página de tu cuenta, corregir tu nombre y eliminar la cuenta. Al eliminarla se borran tus datos personales y tú decides qué pasa con cada estación.",
  "privacy.rights.p2":
    "Los registros de quién cambió qué en una estación conservan un número interno que ya no lleva a ti.",
  "privacy.rights.p3":
    "Para cualquier otra cosa, escribe a la dirección de contacto del pie de página.",
  "terms.eyebrow": "Términos de uso",
  "terms.title": "Qué aceptas al usar MuonHub",
  "terms.lead":
    "MuonHub es un proyecto gratuito y de código abierto para la ciencia y la educación.",
  "terms.data.title": "Tus datos",
  "terms.data.p1":
    "Tus grabaciones son tuyas. Al hacer pública una estación publicas sus datos con la licencia CC BY 4.0: cualquiera puede usarlos si los cita.",
  "terms.data.p2":
    "Si vuelves a hacerla privada, MuonHub deja de mostrarla, pero las copias ya descargadas conservan esa licencia.",
  "terms.use.title": "Uso correcto",
  "terms.use.p1":
    "Publica solo datos que grabaste o que puedes publicar. No intentes entrar en cuentas ajenas, saturar el servicio ni presentar datos inventados como medidos.",
  "terms.use.p2": "Quien lo haga puede perder su cuenta.",
  "terms.limits.title": "Límites",
  "terms.limits.p1":
    "MuonHub se ofrece tal como está, sin garantías. No es un instrumento de seguridad: no lo uses para protección radiológica, alertas de sismos ni ninguna decisión que afecte la seguridad de personas.",
  "terms.limits.p2":
    "Funciona con servicios gratuitos de capacidad limitada, así que puede ir lento o detenerse. Conserva la copia que queda en la computadora que graba.",
  "charts.options": "Opciones de las gráficas",
  "charts.shown": "Gráficas visibles",
  "charts.kind": "Dibujar como",
  "charts.kind.line": "Línea",
  "charts.kind.linePoints": "Línea y puntos",
  "charts.kind.points": "Puntos",
  "charts.kind.step": "Escalones",
  "charts.kind.area": "Área",
  "charts.kind.bars": "Barras",
  "charts.stacked": "Unir las grabaciones sin los huecos",
  "charts.stacked.note":
    "Los minutos grabados están uno al lado del otro, así que la distancia entre dos puntos no es tiempo.",
  "embed.title": "{station}: partículas cargadas por minuto",
  "embed.note": "Últimas 24 horas, tal como se grabaron, sin correcciones. MuonHub, CC BY 4.0.",
  "embed.use": "Usar estos datos en otro lugar",
  "embed.use.frame": "La gráfica dentro de tu página",
  "embed.use.data": "Un día de minutos en JSON, desde la hora de startAt (milisegundos)",
  "embed.use.note":
    "No hace falta una cuenta. Los datos tienen la licencia CC BY 4.0: cita la estación y MuonHub.",
  "network.title": "Red",
  "experiment.kind": "Experimento",
  "experiment.dates": "Del {from} al {to}",
  "experiment.since": "Desde el {from}",
  "experiment.route": "Ruta",
  "experiment.route.point": "{lat}, {lon} a {altitude} m",
  "experiment.recording": "Grabación",
  "experiment.recordingOption": "Grabación {number} ({type})",
  "experiment.none": "Este experimento todavía no tiene grabaciones.",
  "experiment.day.from": "Primer día mostrado",
  "experiment.list.title": "Experimentos",
  "experiment.list.lead":
    "Grabaciones en las que el detector se movió o algo se cambió a propósito. No se mezclan con las estaciones.",
  "network.intro":
    "Cada estación pública de MuonHub y si está enviando datos ahora. Cada dueño elige con qué precisión se muestra la ubicación; las estaciones sin punto público se listan, pero no aparecen en el mapa.",
  "network.stats.stations": "Estaciones públicas",
  "network.stats.sending": "Enviando datos ahora",
  "network.watchLive": "Verla en vivo",
  "network.bridgeNote":
    "Leído del perfil público v5 del detector hasta que el nuevo agente de MuonHub funcione en el laboratorio.",
  "network.join":
    "¿Tienes un detector? Crea una cuenta para registrar tu estación y elegir qué compartir.",
  "network.mapNote":
    "Los círculos marcan ubicaciones aproximadas (unos 11 km); los puntos, exactas, cuando el dueño así lo eligió.",
  "network.mapLabel": "Mapa de estaciones públicas",
  "network.listTitle": "Estaciones públicas",
  "network.active": "Tiene un dispositivo activo",
  "network.idle": "Sin dispositivo activo",
  "network.devices": "Dispositivos: {count}",
  "network.approximate": "Ubicación aproximada (unos 11 km)",
  "network.hidden": "Ubicación oculta",
  "network.notOnMap": "Fuera del mapa por decisión del dueño",
  "network.hero.title": "Todos los detectores, en un planeta",
  "network.hero.lead":
    "Los detectores de munhub-lab hoy, y cada estación registrada en MuonHub a medida que la red crece. Arrastra el planeta para girarlo.",
  "network.stations.title": "Estaciones registradas en MuonHub",
  "network.stations.intro":
    "Estaciones que sus dueños hicieron públicas, con la precisión que cada uno eligió; el detector del laboratorio LEOPARD aparece mientras se instala el nuevo agente.",
  "landing.status.connecting": "Conectando con el detector…",
  "landing.status.live": "En vivo desde {place}",
  "landing.status.quiet": "El detector no ha enviado nada desde las {time} (hora de Quito)",
  "landing.status.quietNever": "El detector no ha enviado nada en los últimos minutos",
  "landing.status.unavailable": "No se pueden obtener los datos en vivo en este momento",
  "landing.hero.title": "Rayos cósmicos, contados en vivo.",
  "landing.hero.titleStart": "Rayos cósmicos,",
  "landing.hero.titleEnd": "contados en vivo.",
  "landing.hero.lead":
    "MuonHub es una red abierta de detectores de rayos cósmicos. Cada partícula que ves caer sobre Quito es real: la contó hace segundos el detector de la USFQ.",
  "landing.hero.cta.lastHour": "Ver los datos en vivo",
  "landing.hero.cta.detectors": "Todos los detectores",
  "landing.live.count": "partículas en lo que va del minuto de las {time} (Quito)",
  "landing.live.countWaiting": "esperando las primeras partículas…",
  "landing.live.lastMinute": "Último minuto",
  "landing.live.sipm": "SiPM promedio",
  "landing.live.temperature": "Temperatura",
  "landing.live.pressure": "Presión",
  "landing.live.source":
    "Desde munhub-lab · LEOPARD-TEST · último minuto hasta las {time} · conteos sin corregir",
  "landing.globe.label": "USFQ · Quito, Ecuador",
  "landing.globe.sublabel": "{count} detectores · {live} enviando ahora",
  "landing.globe.caption":
    "Arrastra para girar el planeta. Cada partícula es una detección real, repetida segundos después; su dirección es ilustrativa.",
  "landing.hour.eyebrow": "Datos en vivo",
  "landing.stream.title": "Cada partícula de {name}, en el momento en que llega",
  "landing.panel.eyebrow": "Detectores reales",
  "landing.panel.title": "Como los muestra munhub-lab",
  "landing.panel.intro":
    "Elige un detector. Cada número y cada gráfica salen de lo que ese detector registró en munhub-lab; nada es simulado.",
  "landing.panel.choose": "Detector",
  "landing.panel.open": "Abrir en munhub-lab",
  "landing.panel.recordedDay": "Su último día registrado, hasta el {date}",
  "landing.panel.loading": "Cargando los datos de este detector desde munhub-lab…",
  "landing.panel.noData": "munhub-lab no tiene minutos registrados para este detector.",
  "landing.panel.events": "Eventos/min",
  "landing.panel.sipmAvg": "SiPM prom.",
  "landing.panel.temp": "Temp.",
  "landing.panel.pressure": "Presión",
  "landing.panel.deadTime": "Tiempo muerto",
  "landing.panel.lastUpdate": "Última actualización",
  "landing.panel.profile": "Perfil",
  "landing.stream.intro":
    "Cada barra es una partícula, en el momento en que cruza el detector. Su altura es el tamaño de su pulso de luz.",
  "landing.stream.small": "pulso pequeño",
  "landing.stream.medium": "mediano",
  "landing.stream.large": "grande",
  "landing.stream.label":
    "Las partículas del último minuto como barras; la más reciente, a la derecha.",
  "landing.stream.ago": "hace {seconds} s",
  "landing.stream.now": "ahora",
  "landing.charts.range": "Intervalo de tiempo",
  "landing.charts.rate": "Tasa de eventos (partículas cargadas por minuto)",
  "landing.charts.deadTime": "Tiempo muerto (%, como lo reporta munhub-lab)",
  "landing.charts.perMinute": "por minuto",
  "landing.charts.sipm": "Señal del SiPM (pulso promedio)",
  "landing.charts.sipmMax": "máx. {value} mV",
  "landing.panel.range": "{count} minutos registrados",
  "landing.charts.temperature": "Temperatura",
  "landing.charts.pressure": "Presión",
  "landing.spectrum.title": "Tamaño de cada pulso de luz",
  "landing.spectrum.unit": "mV · escala logarítmica",
  "landing.spectrum.label":
    "Histograma del tamaño de los pulsos del SiPM de las últimas 1000 partículas, en ejes logarítmicos.",
  "landing.spectrum.caption":
    "Las últimas 1000 partículas, según el tamaño de su pulso de luz (la lectura del SiPM tal como la registra munhub-lab). La mayoría de los pulsos son pequeños, con una cola larga de pulsos mayores.",
  "landing.spectrum.loading": "Cargando los últimos pulsos…",
  "landing.timeline.title": "Cuándo registró datos cada detector en {year}",
  "landing.detectors.liveBadge": "EN VIVO",
  "landing.how.diagramLabel":
    "Diagrama: un rayo cósmico choca con la atmósfera, su cascada de partículas llega al detector, el agente envía el conteo a MuonHub y cualquiera puede verlo.",
  "landing.how.atmosphere": "atmósfera",
  "landing.how.primary": "rayo cósmico del espacio",
  "landing.how.you": "tú",
  "landing.equator.maximum": "el más alto de la Tierra (sudeste asiático)",
  "landing.equator.barsNote":
    "Cuanto más larga la barra, más energía necesita un rayo cósmico para atravesar ahí el escudo magnético de la Tierra.",
  "landing.hour.lowest": "Minuto más bajo",
  "landing.hour.highest": "Minuto más alto",
  "landing.detectors.eyebrow": "La red",
  "landing.detectors.title": "Todos los detectores de MunHub",
  "landing.detectors.intro":
    "Los detectores públicos de munhub-lab, la plataforma de la que nace MuonHub. Uno está enviando datos ahora; los demás registraron sesiones antes.",
  "landing.detectors.live": "Enviando datos ahora",
  "landing.detectors.lastData": "Último dato: {date}",
  "landing.detectors.noData": "Aún sin datos registrados",
  "landing.detectors.sessions": "Sesiones de registro: {count}",
  "landing.detectors.loading": "Cargando los detectores…",
  "landing.detectors.unavailable": "No se puede cargar la lista de detectores en este momento.",
  "landing.detectors.where":
    "MunHub v5 no guarda dónde está cada detector, así que el planeta los muestra a todos en la USFQ, donde funciona MunHub, hasta que sus dueños los ubiquen en MuonHub.",
  "landing.how.eyebrow": "Cómo funciona",
  "landing.equator.eyebrow": "La ciencia",
  "landing.network.eyebrow": "Únete",
  "landing.hour.chartLabel":
    "Partículas cargadas por minuto en la última hora: {count} minutos registrados, de {min} a {max}, promedio {mean}.",
  "landing.hour.loading": "Cargando la última hora…",
  "landing.hour.unavailable": "No se puede cargar la última hora en este momento.",
  "landing.hour.average": "Promedio por minuto",
  "landing.hour.recorded": "Minutos registrados",
  "landing.hour.recordedValue": "{count} de 60",
  "landing.hour.whyTitle": "Por qué los puntos oscilan",
  "landing.hour.why":
    "Las partículas llegan al azar. Un minuto que promedia {mean} conteos suele caer a unos ±{spread} de ese valor: eso es azar, no un cambio en el cielo. Los cambios reales del flujo de rayos cósmicos son de alrededor del uno por ciento; solo aparecen tras horas de conteo, una vez corregidas la presión y la temperatura.",
  "landing.hour.honest":
    "Conteos tal como se registraron: sin corregir por tiempo muerto, presión ni temperatura. Un detector de un solo sensor cuenta partículas cargadas de todo tipo (y algunos rayos gamma); los muones dominan los cambios del total, pero ningún conteo individual se identifica como un muón.",
  "landing.how.title": "De un destello de luz a datos abiertos",
  "landing.how.detector.title": "Un detector",
  "landing.how.detector.body":
    "Un bloque de plástico centellador emite un pequeño destello cuando lo cruza una partícula cargada. Un sensor de luz, un SiPM, convierte cada destello en un pulso eléctrico.",
  "landing.how.agent.title": "Un agente",
  "landing.how.agent.body":
    "Un pequeño programa en la computadora junto al detector cuenta los pulsos y envía un registro por minuto a MuonHub, junto con la presión del aire y la temperatura.",
  "landing.how.open.title": "Datos abiertos",
  "landing.how.open.body":
    "Cada dueño decide qué es público y con qué precisión se muestra la ubicación de su estación. Cualquiera puede ver en vivo una estación pública, como la de esta página.",
  "landing.equator.title": "Por qué medir en el ecuador",
  "landing.equator.body1":
    "El campo magnético de la Tierra desvía los rayos cósmicos cargados, y protege más el ecuador. En los Andes ecuatorianos solo pasan los rayos cósmicos con una rigidez mayor a unos 12–13 GV, uno de los umbrales más altos de la Tierra; cerca de los polos es de alrededor de 1 GV.",
  "landing.equator.body2":
    "Por eso los detectores de aquí registran una señal de la que se filtraron las partículas de baja energía: una visión más limpia de los rayos cósmicos de la galaxia, que las redes del hemisferio norte rara vez ofrecen. A 2400 m sobre el nivel del mar, además, llega al suelo una parte mayor de cada cascada.",
  "landing.equator.cutoff": "rigidez de corte en los Andes ecuatorianos",
  "landing.equator.poles": "cerca de los polos",
  "landing.equator.altitude": "altitud del detector de la USFQ",
  "landing.network.title": "Trae tu detector al planeta.",
  "landing.network.body":
    "MuonHub se construye para que cualquier universidad, colegio o aficionado pueda conectar un detector: registrar una estación, instalar el agente y elegir qué compartir.",
  "landing.network.stationKind":
    "Plástico centellador con un SiPM · conteos por minuto, presión, temperatura",
  "landing.network.live": "Enviando datos ahora",
  "landing.network.quiet": "Sin enviar datos en este momento",
  "landing.network.cta.map": "Ver el mapa de la red",
  "landing.network.cta.join": "Crear una cuenta",
  "landing.footer.about": "MuonHub — ciencia abierta para detectores de rayos cósmicos.",
  "landing.footer.origin":
    "Nació en el laboratorio LEOPARD de la Universidad San Francisco de Quito (USFQ). Creado por Alexander Kholodov.",
  "landing.footer.source": "Código fuente en GitHub",
  "landing.footer.version": "Versión {version}",
  "landing.footer.contact": "Contacto",
  "about.contact.title": "Contacto",
  "about.contact.body": "Preguntas, un detector para sumar o una colaboración: escribe a",
  "landing.footer.dataNote":
    "Los datos en vivo de esta página se leen, solo lectura, de munhub-lab (MunHub v5) hasta que el nuevo agente de MuonHub funcione en el laboratorio.",
  "nav.science": "Ciencia",
  "nav.about": "Acerca de",
  "nav.join": "Únete",
  "nav.data": "Datos abiertos",
  "science.eyebrow": "Ciencia",
  "science.title": "Qué mide de verdad un detector de rayos cósmicos",
  "science.lead":
    "La física detrás de MuonHub, contada con honestidad: de dónde vienen las partículas, qué puede distinguir un detector pequeño y qué no, y por qué un minuto de datos no prueba nada por sí solo.",
  "science.showers.title": "Rayos cósmicos y cascadas atmosféricas",
  "science.showers.p1":
    "Los rayos cósmicos son núcleos atómicos que llegan del espacio; cerca del 89 % son protones. Cuando uno choca con la alta atmósfera, a 15 o 20 km de altura, desata una cascada atmosférica: una lluvia de partículas secundarias que se abre a medida que cae.",
  "science.showers.p2":
    "La cascada tiene tres partes: un núcleo de hadrones que el aire absorbe pronto; una parte electromagnética de electrones, positrones y fotones; y los muones penetrantes, que nacen de la desintegración de piones y kaones.",
  "science.showers.p3":
    "A nivel del mar, cerca del 75–80 % de las partículas cargadas son muones. Más arriba el aire ha absorbido menos de la cascada, así que electrones, fotones y hadrones pesan más: la primera estación de MuonHub, en el campus de la USFQ, está a unos 2 400 m.",
  "science.muon.title": "El muon, y la relatividad cada minuto",
  "science.muon.p1":
    "El muon es un primo pesado del electrón, unas 207 veces su masa, y en reposo vive 2,2 microsegundos. Aun casi a la velocidad de la luz recorrería solo unos 660 m en ese tiempo; sin embargo, muones creados a 15 km de altura llegan al suelo.",
  "science.muon.p2":
    "Con una energía típica de 4 GeV, el tiempo del muon corre unas 38 veces más lento visto desde el suelo, lo que estira su alcance a unos 25 km. Que los muones lleguen al suelo es una prueba directa de la relatividad especial. A nivel del mar cruza una superficie horizontal cerca de un muon por centímetro cuadrado por minuto.",
  "science.detector.title": "Lo que ve el detector",
  "science.detector.p1":
    "Los primeros detectores de MuonHub son del tipo CosmicWatch: un bloque de plástico centellador de unos 5 × 5 × 1 cm y un fotomultiplicador de silicio (SiPM). Una partícula cargada rápida que cruza el plástico de frente deja en él unos 2 MeV; el plástico emite un destello de luz y el SiPM lo convierte en un pulso eléctrico.",
  "science.detector.p2":
    "Un solo SiPM no distingue partículas. Un muon, un electrón y un rayo gamma que arranca un electrón dejan pulsos del mismo tipo. Por eso MuonHub informa una tasa de partículas cargadas (eventos tipo MIP) y nunca llama muon a un evento aislado. Como los muones dominan el flujo cargado —menos en altura, como en Quito—, los cambios lentos de la tasa total siguen en gran parte a los muones cósmicos.",
  "science.detector.p3":
    "Los tamaños de muchos pulsos, dibujados como espectro, muestran un pico ancho —el depósito más probable de una partícula que cruza el plástico— y una cola larga de depósitos mayores. La electrónica recorta los pulsos en unos 180–200 mV, así que los depósitos más grandes marcan todos lo mismo.",
  "science.noise.title": "Por qué un minuto no basta",
  "science.noise.p1":
    "Las partículas llegan al azar. Por eso un conteo N varía cerca de √N solo por azar. Un detector de 25 cm² a unos 2,4 eventos por segundo cuenta unos 144 por minuto: ±8,3 %. En una hora la variación es ±1,1 %; llegar a ±0,3 % toma unas 12 horas.",
  "science.noise.p2":
    "Un cambio real de la tasa de rayos cósmicos suele ser de un uno por ciento o menos. Verlo exige horas de datos, una tasa corregida por los efectos de abajo y una diferencia que se mantenga por encima de tres desviaciones estándar; nunca un solo minuto ruidoso.",
  "science.corrections.title": "Correcciones antes de hablar de señal cósmica",
  "science.corrections.deadTime.title": "Tiempo muerto",
  "science.corrections.deadTime.body":
    "Tras cada evento el detector queda ciego un instante. Los equipos que informan su propio tiempo muerto dan la tasa real directamente: los conteos divididos por el tiempo en que el detector de verdad escuchaba.",
  "science.corrections.pressure.title": "Presión",
  "science.corrections.pressure.body":
    "Más aire sobre el detector absorbe más partículas, así que la tasa baja cuando sube la presión. El tamaño del efecto cambia de un sitio a otro (las estaciones publicadas van de unos −0,08 a −0,24 % por hPa), por eso se ajusta con los datos de cada estación y nunca se supone.",
  "science.corrections.temperature.title": "Temperatura",
  "science.corrections.temperature.body":
    "Cuando la atmósfera se calienta, las cascadas empiezan más arriba, los muones viajan más y más de ellos se desintegran en el camino: en la superficie la tasa baja un poco. Una corrección fina necesita perfiles de temperatura de toda la atmósfera.",
  "science.corrections.note":
    "Los conteos que muestra hoy este sitio aún no están corregidos: son conteos crudos de partículas cargadas.",
  "science.coincidence.title": "Cuándo es correcto decir muon",
  "science.coincidence.p1":
    "Apila dos o más detectores y quédate solo con las partículas que los cruzan todos en una ventana corta de tiempo. Electrones, fotones y ruido electrónico rara vez lo hacen; los muones sí. Con un absorbente como plomo entre los detectores, la pureza de muones puede superar el 99 %, y como la pila solo acepta partículas de un cono de direcciones, permite medir de dónde llegan en promedio.",
  "science.ecuador.title": "Por qué medir en Ecuador",
  "science.ecuador.p1":
    "El campo magnético de la Tierra desvía las partículas cargadas que no tienen suficiente rigidez, el momento por unidad de carga. Cerca de los polos el corte es de alrededor de 1 GV; en los Andes ecuatorianos es de unos 12–13 GV, de los más altos del planeta (el máximo, cerca de 17 GV, está sobre el sudeste asiático).",
  "science.ecuador.p2":
    "Las partículas de baja energía que vienen del Sol quedan fuera, así que la parte cósmica de lo que registra aquí un detector viene de rayos cósmicos galácticos energéticos, una vista que pocas estaciones del mundo tienen. Por la misma razón, aquí prácticamente no se esperan las ráfagas de partículas solares que llegan al suelo cerca de los polos.",
  "science.space.title": "Clima espacial",
  "science.space.p1":
    "Cuando el Sol lanza hacia la Tierra una nube de plasma magnetizado, esa nube aparta a los rayos cósmicos galácticos: la tasa cae en pocas horas entre 1 % y cerca de 10 %, según el sitio, y se recupera en días o semanas. Es un decrecimiento Forbush, y confirmarlo exige comparar con monitores de neutrones (NMDB) y con datos del viento solar y de eventos solares (NOAA SWPC, NASA DONKI).",
  "science.space.p2":
    "A lo largo del ciclo solar de 11 años la tasa también va en sentido contrario a la actividad del Sol: más actividad, menos rayos cósmicos.",
  "science.references.title": "Referencias",
  "about.eyebrow": "Acerca de",
  "about.title": "Una plataforma abierta para detectores de rayos cósmicos",
  "about.lead":
    "MuonHub reúne lo que registra cada detector, lo guarda con seguridad y deja que su dueño decida qué compartir. Empezó con un detector en un laboratorio universitario de Quito.",
  "about.who.title": "Quién está detrás",
  "about.who.creator.title": "Creado por Alexander Kholodov",
  "about.who.creator.body": "Dirige el proyecto, en la Universidad San Francisco de Quito (USFQ).",
  "about.who.lab.title": "LEOPARD Lab, USFQ",
  "about.who.lab.body": "El laboratorio donde funciona el primer detector y registra cada día.",
  "about.who.firmware.title": "Firmware MuNRa",
  "about.who.firmware.body":
    "El firmware del detector, derivado del diseño abierto CosmicWatch v3X.",
  "about.history.title": "De MuNRa a MuonHub",
  "about.history.intro": "Seis versiones, cada una reconstruida sobre lo que enseñó la anterior.",
  "about.history.v1":
    "Una aplicación de escritorio en Python que leía el detector y guardaba sus datos en la computadora.",
  "about.history.v2": "El paso a la web, con una base de datos compartida.",
  "about.history.v3": "Cuentas con roles, sesiones de registro y un panel de administración.",
  "about.history.v4":
    "Lectura del detector directamente desde el navegador, refuerzo de seguridad, traducciones, gráficos rápidos y perfiles compartidos.",
  "about.history.v5":
    "Una reescritura completa con nuevo nombre: datos en vivo eficientes, un puente para navegadores sin acceso serial, carga de sesiones y organizaciones. Sigue en producción.",
  "about.history.v6":
    "Una reconstrucción desde cero: un agente sin interfaz junto al detector, estaciones compartidas en tus términos, datos confiables minuto a minuto y un diseño que se mantiene dentro del nivel gratuito de sus servicios en la nube.",
  "about.history.table": "Tabla de las versiones de MuonHub",
  "about.history.version": "Versión",
  "about.history.name": "Nombre",
  "about.history.what": "Qué fue",
  "about.now.title": "Dónde está hoy",
  "about.now.p1":
    "Esta es una beta de MuonHub 6. Las cuentas, estaciones, dispositivos, flujos y sus paneles funcionan; los datos en vivo de la portada aún llegan, solo lectura, de la versión anterior (MunHub 5) hasta que el nuevo agente funcione en el laboratorio.",
  "about.now.p2":
    "El código es software libre con licencia MIT, y cualquiera puede leerlo en GitHub.",
  "join.eyebrow": "Únete",
  "join.title": "Lleva tu detector a la red",
  "join.lead":
    "Cualquiera con un detector tipo CosmicWatch y una computadora puede sumar una estación. Tus datos siguen siendo tuyos: decides qué es público y con qué precisión se muestra tu ubicación.",
  "join.steps.title": "Seis pasos",
  "join.step.account.title": "Crea una cuenta",
  "join.step.account.body": "Con tu correo y una contraseña. Es gratis.",
  "join.step.station.title": "Registra tu estación",
  "join.step.station.body":
    "Dónde está el detector. La ubicación exacta queda privada; tú eliges qué ven los visitantes: exacta, aproximada, ciudad, país o nada.",
  "join.step.device.title": "Agrega tu dispositivo",
  "join.step.device.body":
    "CosmicWatch v2, CosmicWatch v3X o MuNRa por ahora, con su tamaño y orientación.",
  "join.step.stream.title": "Empieza un flujo",
  "join.step.stream.body": "Un flujo es el registro de un dispositivo, guardado minuto a minuto.",
  "join.step.agent.title": "Ejecuta el agente",
  "join.step.agent.body":
    "Un programa pequeño en una computadora con Linux (Ubuntu, x64) conectada al detector por USB. Guarda primero cada línea en la computadora y sube solo minutos completos, así que una falla de red no pierde nada.",
  "join.step.share.title": "Compártela",
  "join.step.share.body":
    "Invita a personas a ver o editar, o haz pública la estación para que aparezca en el mapa de la red.",
  "join.agentGuide": "Guía de instalación del agente",
  "join.later":
    "Más adelante: otros detectores, con una terminal para configurar un dispositivo desconocido y un catálogo revisado de tipos de dispositivo.",
  "data.eyebrow": "Datos abiertos",
  "data.title": "Datos públicos, libres de usar y de citar",
  "data.lead":
    "MuonHub es ciencia abierta: cualquiera puede usar los datos públicos de una estación siempre que la cite, y el código es software libre.",
  "data.licences.title": "Licencias",
  "data.licence.data.title": "Datos públicos: CC BY 4.0",
  "data.licence.data.body":
    "Úsalos, compártelos y adáptalos para cualquier fin, citando a MuonHub y a la estación.",
  "data.licence.code.title": "Código: MIT",
  "data.licence.code.body": "Libre de usar, copiar y cambiar, conservando el aviso de copyright.",
  "data.licence.private.title": "Lo privado sigue privado",
  "data.licence.private.body":
    "Los datos que el dueño no ha hecho públicos los ven solo el dueño y las personas que invita.",
  "data.record.title": "Qué guarda un minuto",
  "data.record.p1":
    "Cada flujo se guarda como minutos completos: cuántos eventos (pulsos) se contaron, el tiempo en que el detector de verdad escuchaba, un resumen del tamaño de los pulsos, y la temperatura y la presión cuando el equipo las informa. Los minutos incompletos nunca se guardan, y un hueco sigue siendo un hueco, nunca un cero.",
  "data.cite.title": "Cómo citar",
  "data.cite.p1":
    "Hasta que cada conjunto de datos tenga su propio DOI, previsto para MuonHub 6.0, cita el software y la estación:",
  "data.cite.software": "Kholodov, A. MuonHub, versión {version}. {url}",
  "data.cite.station":
    "Estación <nombre>, MuonHub, datos del <primer día> al <último día>, con licencia CC BY 4.0.",
  "data.download.title": "Descargas",
  "data.download.p1":
    "Las descargas públicas aún no están disponibles. En esta beta, los dueños ven sus flujos en el panel; la exportación y las descargas públicas llegan en una versión posterior.",
};
