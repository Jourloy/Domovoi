/*
 * Language of the built-in texts and number formats. No "use client": plain functions for server and client parts.
 * The app names the current language with `setLocaleSource`; without it everything stays Russian.
 */
import {de, enGB, es, fr, ptBR, ru, zhCN} from "react-day-picker/locale";

const intlCodes = {
	ru: "ru-RU",
	en: "en-GB",
	es: "es-ES",
	"pt-BR": "pt-BR",
	zh: "zh-CN",
	de: "de-DE",
	fr: "fr-FR",
};
export type LocaleCode = keyof typeof intlCodes;

const calendarLocales = {ru, en: enGB, es, "pt-BR": ptBR, zh: zhCN, de, fr};

/** Shared by the server and client copies of this module. */
const sourceKey = Symbol.for("a00.locale-source");
type Shared = {[sourceKey]?: () => LocaleCode};

/** `source` is called on every read: on a server each request can have its own language. */
export function setLocaleSource(source: () => LocaleCode) {
	(globalThis as Shared)[sourceKey] = source;
}

function current(): LocaleCode {
	return (globalThis as Shared)[sourceKey]?.() ?? "ru";
}

export function intlLocale() {
	return intlCodes[current()];
}

export function calendarLocale() {
	return calendarLocales[current()];
}

type Translations = Record<Exclude<LocaleCode, "ru">, string>;

const row = (en: string, es: string, pt: string, zh: string, de: string, fr: string): Translations => ({
	en,
	es,
	"pt-BR": pt,
	zh,
	de,
	fr,
});

const dictionary = {
	"Боковая панель": row("Sidebar", "Barra lateral", "Barra lateral", "侧边栏", "Seitenleiste", "Barre latérale"),
	"Разделы и действия приложения.": row("App sections and actions.", "Secciones y acciones de la aplicación.", "Seções e ações do aplicativo.", "应用的栏目和操作。", "Bereiche und Aktionen der App.", "Sections et actions de l’application."),
	"Переключить боковую панель": row("Toggle sidebar", "Mostrar u ocultar la barra lateral", "Mostrar ou ocultar a barra lateral", "显示或隐藏侧边栏", "Seitenleiste ein- oder ausblenden", "Afficher ou masquer la barre latérale"),
	"Постраничная навигация": row("Pagination", "Paginación", "Paginação", "分页导航", "Seitennavigation", "Pagination"),
	Предыдущая: row("Previous", "Anterior", "Anterior", "上一页", "Zurück", "Précédente"),
	Следующая: row("Next", "Siguiente", "Próxima", "下一页", "Weiter", "Suivante"),
	"Предыдущая страница": row("Previous page", "Página anterior", "Página anterior", "上一页", "Vorherige Seite", "Page précédente"),
	"Следующая страница": row("Next page", "Página siguiente", "Próxima página", "下一页", "Nächste Seite", "Page suivante"),
	"Другие страницы": row("More pages", "Más páginas", "Mais páginas", "更多页面", "Weitere Seiten", "Autres pages"),
	"Идёт выполнение": row("In progress", "En curso", "Em andamento", "正在进行", "Wird ausgeführt", "En cours"),
	Уведомления: row("Notifications", "Notificaciones", "Notificações", "通知", "Benachrichtigungen", "Notifications"),
	"Закрыть уведомление": row("Close notification", "Cerrar notificación", "Fechar notificação", "关闭通知", "Benachrichtigung schließen", "Fermer la notification"),
	Успешно: row("Success", "Listo", "Concluído", "成功", "Erfolgreich", "Réussi"),
	Информация: row("Information", "Información", "Informação", "信息", "Information", "Information"),
	Предупреждение: row("Warning", "Advertencia", "Aviso", "警告", "Warnung", "Avertissement"),
	Ошибка: row("Error", "Error", "Erro", "错误", "Fehler", "Erreur"),
	Загрузка: row("Loading", "Cargando", "Carregando", "加载中", "Wird geladen", "Chargement"),
	"Загрузка…": row("Loading…", "Cargando…", "Carregando…", "加载中…", "Wird geladen…", "Chargement…"),
	карусель: row("carousel", "carrusel", "carrossel", "轮播", "Karussell", "carrousel"),
	Слайды: row("Slides", "Diapositivas", "Slides", "幻灯片", "Folien", "Diapositives"),
	слайд: row("slide", "diapositiva", "slide", "幻灯片", "Folie", "diapositive"),
	"Предыдущий слайд": row("Previous slide", "Diapositiva anterior", "Slide anterior", "上一张", "Vorherige Folie", "Diapositive précédente"),
	"Следующий слайд": row("Next slide", "Diapositiva siguiente", "Próximo slide", "下一张", "Nächste Folie", "Diapositive suivante"),
	Очистить: row("Clear", "Borrar", "Limpar", "清除", "Leeren", "Effacer"),
	"Открыть список": row("Open list", "Abrir la lista", "Abrir lista", "打开列表", "Liste öffnen", "Ouvrir la liste"),
	"Ничего не\u00a0найдено": row("Nothing found", "No se encontró nada", "Nada encontrado", "未找到任何内容", "Nichts gefunden", "Aucun résultat"),
	"Убрать «{item}»": row("Remove “{item}”", "Quitar «{item}»", "Remover “{item}”", "移除“{item}”", "„{item}“ entfernen", "Retirer «\u00a0{item}\u00a0»"),
	Убрать: row("Remove", "Quitar", "Remover", "移除", "Entfernen", "Retirer"),
	"Ход опроса": row("Survey progress", "Progreso de la encuesta", "Progresso do questionário", "问卷进度", "Fortschritt der Umfrage", "Progression du questionnaire"),
	"Вопрос {current}\u00a0из\u00a0{total}": row("Question {current} of {total}", "Pregunta {current} de {total}", "Pergunta {current} de {total}", "第 {current} 题，共 {total} 题", "Frage {current} von {total}", "Question {current} sur {total}"),
	"Выберите ответ, чтобы продолжить": row("Choose an answer to continue", "Elige una respuesta para continuar", "Escolha uma resposta para continuar", "请选择一个答案以继续", "Wähle eine Antwort, um fortzufahren", "Choisissez une réponse pour continuer"),
	"Выберите ответ или пропустите вопрос": row("Choose an answer or skip the question", "Elige una respuesta u omite la pregunta", "Escolha uma resposta ou pule a pergunta", "请选择答案或跳过此题", "Wähle eine Antwort oder überspringe die Frage", "Choisissez une réponse ou passez la question"),
	Назад: row("Back", "Atrás", "Voltar", "返回", "Zurück", "Retour"),
	Пропустить: row("Skip", "Omitir", "Pular", "跳过", "Überspringen", "Passer"),
	Далее: row("Next", "Siguiente", "Próximo", "下一步", "Weiter", "Suivant"),
	Отправить: row("Submit", "Enviar", "Enviar", "提交", "Absenden", "Envoyer"),
	Закрыть: row("Close", "Cerrar", "Fechar", "关闭", "Schließen", "Fermer"),
	"Выберите дату": row("Pick a date", "Elige una fecha", "Escolha uma data", "选择日期", "Datum wählen", "Choisissez une date"),
	"Готовые даты": row("Preset dates", "Fechas predefinidas", "Datas predefinidas", "预设日期", "Vorgegebene Daten", "Dates prédéfinies"),
	"Выбор даты": row("Date selection", "Selección de fecha", "Seleção de data", "日期选择", "Datumsauswahl", "Sélection de la date"),
	"Выберите период": row("Pick a period", "Elige un período", "Escolha um período", "选择时间段", "Zeitraum wählen", "Choisissez une période"),
	"Готовые периоды": row("Preset periods", "Períodos predefinidos", "Períodos predefinidos", "预设时间段", "Vorgegebene Zeiträume", "Périodes prédéfinies"),
	"Выбор периода": row("Period selection", "Selección de período", "Seleção de período", "时间段选择", "Zeitraumauswahl", "Sélection de la période"),
	"Выбрать дату": row("Pick a date", "Elegir una fecha", "Escolher data", "选择日期", "Datum wählen", "Choisir une date"),
	"дд.мм.гггг": row("dd/mm/yyyy", "dd/mm/aaaa", "dd/mm/aaaa", "年/月/日", "TT.MM.JJJJ", "jj/mm/aaaa"),
	Таблица: row("Table", "Tabla", "Tabela", "表格", "Tabelle", "Tableau"),
	"Изменить размер панелей": row("Resize panels", "Cambiar el tamaño de los paneles", "Redimensionar painéis", "调整面板大小", "Bereichsgröße ändern", "Redimensionner les panneaux"),
	Команды: row("Commands", "Comandos", "Comandos", "命令", "Befehle", "Commandes"),
	"Командное меню": row("Command menu", "Menú de comandos", "Menu de comandos", "命令菜单", "Befehlsmenü", "Menu des commandes"),
	"Введите команду или начните поиск": row("Type a command or start searching", "Escribe un comando o empieza a buscar", "Digite um comando ou comece a buscar", "输入命令或开始搜索", "Befehl eingeben oder suchen", "Saisissez une commande ou lancez une recherche"),
	Результаты: row("Results", "Resultados", "Resultados", "结果", "Ergebnisse", "Résultats"),
	"Навигационная цепочка": row("Breadcrumbs", "Ruta de navegación", "Trilha de navegação", "面包屑导航", "Navigationspfad", "Fil d’Ariane"),
	"Скрытые разделы": row("Hidden sections", "Secciones ocultas", "Seções ocultas", "隐藏的栏目", "Ausgeblendete Bereiche", "Sections masquées"),
	Сообщения: row("Messages", "Mensajes", "Mensagens", "消息", "Nachrichten", "Messages"),
	"Прокрутить вниз": row("Scroll down", "Desplazar hacia abajo", "Rolar para baixo", "向下滚动", "Nach unten scrollen", "Défiler vers le bas"),
	"Прокрутить вверх": row("Scroll up", "Desplazar hacia arriba", "Rolar para cima", "向上滚动", "Nach oben scrollen", "Défiler vers le haut"),
	"Свернуть меню": row("Collapse menu", "Contraer el menú", "Recolher menu", "收起菜单", "Menü einklappen", "Réduire le menu"),
	"Закрепить меню": row("Pin menu", "Fijar el menú", "Fixar menu", "固定菜单", "Menü anheften", "Épingler le menu"),
	"Основная навигация": row("Main navigation", "Navegación principal", "Navegação principal", "主导航", "Hauptnavigation", "Navigation principale"),
	БП: row("SB", "BL", "BL", "侧", "SL", "BL"),
	"Навигация боковой панели": row("Sidebar navigation", "Navegación de la barra lateral", "Navegação da barra lateral", "侧边栏导航", "Navigation der Seitenleiste", "Navigation de la barre latérale"),
	"Обновлено в": row("Updated at", "Actualizado a las", "Atualizado às", "更新于", "Aktualisiert um", "Mis à jour à"),
	"Нет данных": row("No data", "Sin datos", "Sem dados", "暂无数据", "Keine Daten", "Aucune donnée"),
	"Таблица данных": row("Data table", "Tabla de datos", "Tabela de dados", "数据表", "Datentabelle", "Tableau de données"),
	Значение: row("Value", "Valor", "Valor", "值", "Wert", "Valeur"),
	"Разделы страницы": row("Page sections", "Secciones de la página", "Seções da página", "页面栏目", "Seitenabschnitte", "Sections de la page"),
	"Открыть меню": row("Open menu", "Abrir el menú", "Abrir menu", "打开菜单", "Menü öffnen", "Ouvrir le menu"),
	"Закрыть меню": row("Close menu", "Cerrar el menú", "Fechar menu", "关闭菜单", "Menü schließen", "Fermer le menu"),
	"Ничего не найдено": row("Nothing found", "No se encontró nada", "Nada encontrado", "未找到任何内容", "Nichts gefunden", "Aucun résultat"),
	"Загрузка данных": row("Loading data", "Cargando datos", "Carregando dados", "正在加载数据", "Daten werden geladen", "Chargement des données"),
	"Поиск по таблице": row("Search the table", "Buscar en la tabla", "Buscar na tabela", "搜索表格", "Tabelle durchsuchen", "Rechercher dans le tableau"),
	Поиск: row("Search", "Buscar", "Buscar", "搜索", "Suche", "Rechercher"),
	Столбцы: row("Columns", "Columnas", "Colunas", "列", "Spalten", "Colonnes"),
	"Показать столбцы": row("Show columns", "Mostrar columnas", "Mostrar colunas", "显示列", "Spalten anzeigen", "Afficher les colonnes"),
	"Выбрать все строки на странице": row("Select all rows on the page", "Seleccionar todas las filas de la página", "Selecionar todas as linhas da página", "选择本页所有行", "Alle Zeilen der Seite auswählen", "Sélectionner toutes les lignes de la page"),
	"Выбрать строку": row("Select row", "Seleccionar fila", "Selecionar linha", "选择此行", "Zeile auswählen", "Sélectionner la ligne"),
	"По возрастанию": row("Ascending", "Ascendente", "Crescente", "升序", "Aufsteigend", "Croissant"),
	"По убыванию": row("Descending", "Descendente", "Decrescente", "降序", "Absteigend", "Décroissant"),
	"Сбросить сортировку": row("Reset sorting", "Restablecer el orden", "Redefinir ordenação", "重置排序", "Sortierung zurücksetzen", "Réinitialiser le tri"),
	"Скрыть столбец": row("Hide column", "Ocultar columna", "Ocultar coluna", "隐藏列", "Spalte ausblenden", "Masquer la colonne"),
	"Сортировка: {title}": row("Sorting: {title}", "Orden: {title}", "Ordenação: {title}", "排序：{title}", "Sortierung: {title}", "Tri : {title}"),
	"Сортировка: {title}, по возрастанию": row("Sorting: {title}, ascending", "Orden: {title}, ascendente", "Ordenação: {title}, crescente", "排序：{title}，升序", "Sortierung: {title}, aufsteigend", "Tri : {title}, croissant"),
	"Сортировка: {title}, по убыванию": row("Sorting: {title}, descending", "Orden: {title}, descendente", "Ordenação: {title}, decrescente", "排序：{title}，降序", "Sortierung: {title}, absteigend", "Tri : {title}, décroissant"),
	"Сбросить фильтр": row("Reset filter", "Restablecer el filtro", "Limpar filtro", "重置筛选", "Filter zurücksetzen", "Réinitialiser le filtre"),
	"Выбрано\u00a0{count}": row("{count} selected", "Seleccionados: {count}", "Selecionados: {count}", "已选 {count} 项", "{count} ausgewählt", "Sélection : {count}"),
	"Выбрано\u00a0{selected}\u00a0из\u00a0{total}\u00a0строки": row("{selected} of {total} row selected", "Seleccionadas {selected} de {total} fila", "Selecionadas {selected} de {total} linha", "已选 {selected} 行，共 {total} 行", "{selected} von {total} Zeile ausgewählt", "{selected} ligne sélectionnée sur {total}"),
	"Выбрано\u00a0{selected}\u00a0из\u00a0{total}\u00a0строк": row("{selected} of {total} rows selected", "Seleccionadas {selected} de {total} filas", "Selecionadas {selected} de {total} linhas", "已选 {selected} 行，共 {total} 行", "{selected} von {total} Zeilen ausgewählt", "Lignes sélectionnées : {selected} sur {total}"),
	"Строк на\u00a0странице": row("Rows per page", "Filas por página", "Linhas por página", "每页行数", "Zeilen pro Seite", "Lignes par page"),
	"Страница\u00a0{page}\u00a0из\u00a0{pages}": row("Page {page} of {pages}", "Página {page} de {pages}", "Página {page} de {pages}", "第 {page} 页，共 {pages} 页", "Seite {page} von {pages}", "Page {page} sur {pages}"),
	"На первую страницу": row("First page", "Ir a la primera página", "Ir para a primeira página", "第一页", "Zur ersten Seite", "Première page"),
	"На предыдущую страницу": row("Previous page", "Ir a la página anterior", "Ir para a página anterior", "上一页", "Zur vorherigen Seite", "Page précédente"),
	"На следующую страницу": row("Next page", "Ir a la página siguiente", "Ir para a próxima página", "下一页", "Zur nächsten Seite", "Page suivante"),
	"На последнюю страницу": row("Last page", "Ir a la última página", "Ir para a última página", "最后一页", "Zur letzten Seite", "Dernière page"),
	"Постраничная навигация таблицы": row("Table pagination", "Paginación de la tabla", "Paginação da tabela", "表格分页导航", "Seitennavigation der Tabelle", "Pagination du tableau"),
};

/** A built-in text in the current language. `{name}` in the text is replaced with the value of the same name. */
export function uiText(text: keyof typeof dictionary, values: Record<string, string | number> = {}) {
	const locale = current();
	const message = locale === "ru" ? text : dictionary[text][locale];
	return message.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}
