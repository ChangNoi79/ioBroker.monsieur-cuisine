"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var names_exports = {};
__export(names_exports, {
  NAME_TRANSLATIONS: () => NAME_TRANSLATIONS
});
module.exports = __toCommonJS(names_exports);
const NAME_TRANSLATIONS = {
  "Device information": {
    ru: "\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F \u043E\u0431 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435",
    pt: "Informa\xE7\xF5es do dispositivo",
    nl: "Apparaatinformatie",
    fr: "Informations sur l'appareil",
    it: "Informazioni sul dispositivo",
    es: "Informaci\xF3n del dispositivo",
    pl: "Informacje o urz\u0105dzeniu",
    uk: "\u0406\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0456\u044F \u043F\u0440\u043E \u043F\u0440\u0438\u0441\u0442\u0440\u0456\u0439",
    "zh-cn": "\u8BBE\u5907\u4FE1\u606F"
  },
  "Device online": {
    ru: "\u0423\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E \u0432 \u0441\u0435\u0442\u0438",
    pt: "Dispositivo online",
    nl: "Apparaat online",
    fr: "Appareil en ligne",
    it: "Dispositivo online",
    es: "Dispositivo en l\xEDnea",
    pl: "Urz\u0105dzenie online",
    uk: "\u041F\u0440\u0438\u0441\u0442\u0440\u0456\u0439 \u0443 \u043C\u0435\u0440\u0435\u0436\u0456",
    "zh-cn": "\u8BBE\u5907\u5728\u7EBF"
  },
  "Device not reachable": {
    ru: "\u0423\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E",
    pt: "Dispositivo inacess\xEDvel",
    nl: "Apparaat niet bereikbaar",
    fr: "Appareil injoignable",
    it: "Dispositivo non raggiungibile",
    es: "Dispositivo no accesible",
    pl: "Urz\u0105dzenie nieosi\u0105galne",
    uk: "\u041F\u0440\u0438\u0441\u0442\u0440\u0456\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0438\u0439",
    "zh-cn": "\u8BBE\u5907\u65E0\u6CD5\u8BBF\u95EE"
  },
  Model: {
    ru: "\u041C\u043E\u0434\u0435\u043B\u044C",
    pt: "Modelo",
    nl: "Model",
    fr: "Mod\xE8le",
    it: "Modello",
    es: "Modelo",
    pl: "Model",
    uk: "\u041C\u043E\u0434\u0435\u043B\u044C",
    "zh-cn": "\u578B\u53F7"
  },
  Name: {
    ru: "\u0418\u043C\u044F",
    pt: "Nome",
    nl: "Naam",
    fr: "Nom",
    it: "Nome",
    es: "Nombre",
    pl: "Nazwa",
    uk: "\u041D\u0430\u0437\u0432\u0430",
    "zh-cn": "\u540D\u79F0"
  },
  Status: {
    ru: "\u0421\u0442\u0430\u0442\u0443\u0441",
    pt: "Estado",
    nl: "Status",
    fr: "Statut",
    it: "Stato",
    es: "Estado",
    pl: "Status",
    uk: "\u0421\u0442\u0430\u0442\u0443\u0441",
    "zh-cn": "\u72B6\u6001"
  },
  "State (prepare, running, pause, done \u2026)": {
    ru: "\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 (prepare, running, pause, done \u2026)",
    pt: "Estado (prepare, running, pause, done \u2026)",
    nl: "Toestand (prepare, running, pause, done \u2026)",
    fr: "\xC9tat (prepare, running, pause, done \u2026)",
    it: "Stato (prepare, running, pause, done \u2026)",
    es: "Estado (prepare, running, pause, done \u2026)",
    pl: "Stan (prepare, running, pause, done \u2026)",
    uk: "\u0421\u0442\u0430\u043D (prepare, running, pause, done \u2026)",
    "zh-cn": "\u72B6\u6001 (prepare, running, pause, done \u2026)"
  },
  Cooking: {
    ru: "\u0413\u043E\u0442\u043E\u0432\u0438\u0442",
    pt: "A cozinhar",
    nl: "Bezig met koken",
    fr: "Cuisson en cours",
    it: "In cottura",
    es: "Cocinando",
    pl: "Gotuje",
    uk: "\u0413\u043E\u0442\u0443\u0454",
    "zh-cn": "\u6B63\u5728\u70F9\u996A"
  },
  "Finished (true when done, false on next start)": {
    ru: "\u0413\u043E\u0442\u043E\u0432\u043E (true \u043F\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u0438, false \u043F\u0440\u0438 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u043C \u0437\u0430\u043F\u0443\u0441\u043A\u0435)",
    pt: "Conclu\xEDdo (true ao terminar, false no pr\xF3ximo in\xEDcio)",
    nl: "Klaar (true wanneer klaar, false bij de volgende start)",
    fr: "Termin\xE9 (true \xE0 la fin, false au prochain d\xE9marrage)",
    it: "Terminato (true al termine, false al prossimo avvio)",
    es: "Terminado (true al terminar, false en el pr\xF3ximo inicio)",
    pl: "Gotowe (true po zako\u0144czeniu, false przy nast\u0119pnym starcie)",
    uk: "\u0413\u043E\u0442\u043E\u0432\u043E (true \u043F\u0456\u0441\u043B\u044F \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043D\u044F, false \u043F\u0440\u0438 \u043D\u0430\u0441\u0442\u0443\u043F\u043D\u043E\u043C\u0443 \u0437\u0430\u043F\u0443\u0441\u043A\u0443)",
    "zh-cn": "\u5DF2\u5B8C\u6210\uFF08\u5B8C\u6210\u65F6\u4E3A true\uFF0C\u4E0B\u6B21\u542F\u52A8\u65F6\u4E3A false\uFF09"
  },
  "Recipe step finished": {
    ru: "\u0428\u0430\u0433 \u0440\u0435\u0446\u0435\u043F\u0442\u0430 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D",
    pt: "Passo da receita conclu\xEDdo",
    nl: "Receptstap klaar",
    fr: "\xC9tape de recette termin\xE9e",
    it: "Passaggio della ricetta terminato",
    es: "Paso de la receta terminado",
    pl: "Krok przepisu zako\u0144czony",
    uk: "\u041A\u0440\u043E\u043A \u0440\u0435\u0446\u0435\u043F\u0442\u0430 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043E",
    "zh-cn": "\u98DF\u8C31\u6B65\u9AA4\u5DF2\u5B8C\u6210"
  },
  "Operating mode": {
    ru: "\u0420\u0435\u0436\u0438\u043C \u0440\u0430\u0431\u043E\u0442\u044B",
    pt: "Modo de funcionamento",
    nl: "Bedrijfsmodus",
    fr: "Mode de fonctionnement",
    it: "Modalit\xE0 di funzionamento",
    es: "Modo de funcionamiento",
    pl: "Tryb pracy",
    uk: "\u0420\u0435\u0436\u0438\u043C \u0440\u043E\u0431\u043E\u0442\u0438",
    "zh-cn": "\u8FD0\u884C\u6A21\u5F0F"
  },
  "Target temperature": {
    ru: "\u0417\u0430\u0434\u0430\u043D\u043D\u0430\u044F \u0442\u0435\u043C\u043F\u0435\u0440\u0430\u0442\u0443\u0440\u0430",
    pt: "Temperatura alvo",
    nl: "Doeltemperatuur",
    fr: "Temp\xE9rature cible",
    it: "Temperatura impostata",
    es: "Temperatura objetivo",
    pl: "Temperatura docelowa",
    uk: "\u0417\u0430\u0434\u0430\u043D\u0430 \u0442\u0435\u043C\u043F\u0435\u0440\u0430\u0442\u0443\u0440\u0430",
    "zh-cn": "\u76EE\u6807\u6E29\u5EA6"
  },
  "Speed level": {
    ru: "\u0423\u0440\u043E\u0432\u0435\u043D\u044C \u0441\u043A\u043E\u0440\u043E\u0441\u0442\u0438",
    pt: "N\xEDvel de velocidade",
    nl: "Snelheidsniveau",
    fr: "Niveau de vitesse",
    it: "Livello di velocit\xE0",
    es: "Nivel de velocidad",
    pl: "Poziom pr\u0119dko\u015Bci",
    uk: "\u0420\u0456\u0432\u0435\u043D\u044C \u0448\u0432\u0438\u0434\u043A\u043E\u0441\u0442\u0456",
    "zh-cn": "\u901F\u5EA6\u6863\u4F4D"
  },
  "Direction (right/left)": {
    ru: "\u041D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 (right/left)",
    pt: "Sentido (right/left)",
    nl: "Draairichting (right/left)",
    fr: "Sens de rotation (right/left)",
    it: "Direzione (right/left)",
    es: "Sentido de giro (right/left)",
    pl: "Kierunek (right/left)",
    uk: "\u041D\u0430\u043F\u0440\u044F\u043C\u043E\u043A (right/left)",
    "zh-cn": "\u65CB\u8F6C\u65B9\u5411 (right/left)"
  },
  "Remaining time": {
    ru: "\u041E\u0441\u0442\u0430\u0432\u0448\u0435\u0435\u0441\u044F \u0432\u0440\u0435\u043C\u044F",
    pt: "Tempo restante",
    nl: "Resterende tijd",
    fr: "Temps restant",
    it: "Tempo rimanente",
    es: "Tiempo restante",
    pl: "Pozosta\u0142y czas",
    uk: "\u0417\u0430\u043B\u0438\u0448\u043E\u043A \u0447\u0430\u0441\u0443",
    "zh-cn": "\u5269\u4F59\u65F6\u95F4"
  },
  "Remaining time (mm:ss)": {
    ru: "\u041E\u0441\u0442\u0430\u0432\u0448\u0435\u0435\u0441\u044F \u0432\u0440\u0435\u043C\u044F (\u043C\u043C:\u0441\u0441)",
    pt: "Tempo restante (mm:ss)",
    nl: "Resterende tijd (mm:ss)",
    fr: "Temps restant (mm:ss)",
    it: "Tempo rimanente (mm:ss)",
    es: "Tiempo restante (mm:ss)",
    pl: "Pozosta\u0142y czas (mm:ss)",
    uk: "\u0417\u0430\u043B\u0438\u0448\u043E\u043A \u0447\u0430\u0441\u0443 (\u0445\u0445:\u0441\u0441)",
    "zh-cn": "\u5269\u4F59\u65F6\u95F4 (mm:ss)"
  },
  "Elapsed time": {
    ru: "\u041F\u0440\u043E\u0448\u0435\u0434\u0448\u0435\u0435 \u0432\u0440\u0435\u043C\u044F",
    pt: "Tempo decorrido",
    nl: "Verstreken tijd",
    fr: "Temps \xE9coul\xE9",
    it: "Tempo trascorso",
    es: "Tiempo transcurrido",
    pl: "Czas, kt\xF3ry up\u0142yn\u0105\u0142",
    uk: "\u041C\u0438\u043D\u0443\u043B\u0438\u0439 \u0447\u0430\u0441",
    "zh-cn": "\u5DF2\u7528\u65F6\u95F4"
  },
  "Total time": {
    ru: "\u041E\u0431\u0449\u0435\u0435 \u0432\u0440\u0435\u043C\u044F",
    pt: "Tempo total",
    nl: "Totale tijd",
    fr: "Dur\xE9e totale",
    it: "Tempo totale",
    es: "Tiempo total",
    pl: "Ca\u0142kowity czas",
    uk: "\u0417\u0430\u0433\u0430\u043B\u044C\u043D\u0438\u0439 \u0447\u0430\u0441",
    "zh-cn": "\u603B\u65F6\u95F4"
  },
  "Timer counts down (false = stopwatch)": {
    ru: "\u0422\u0430\u0439\u043C\u0435\u0440 \u043E\u0431\u0440\u0430\u0442\u043D\u043E\u0433\u043E \u043E\u0442\u0441\u0447\u0451\u0442\u0430 (false = \u0441\u0435\u043A\u0443\u043D\u0434\u043E\u043C\u0435\u0440)",
    pt: "Temporizador decrescente (false = cron\xF3metro)",
    nl: "Timer telt af (false = stopwatch)",
    fr: "Minuterie d\xE9croissante (false = chronom\xE8tre)",
    it: "Timer con conto alla rovescia (false = cronometro)",
    es: "Temporizador descendente (false = cron\xF3metro)",
    pl: "Minutnik odlicza w d\xF3\u0142 (false = stoper)",
    uk: "\u0422\u0430\u0439\u043C\u0435\u0440 \u0437\u0432\u043E\u0440\u043E\u0442\u043D\u043E\u0433\u043E \u0432\u0456\u0434\u043B\u0456\u043A\u0443 (false = \u0441\u0435\u043A\u0443\u043D\u0434\u043E\u043C\u0456\u0440)",
    "zh-cn": "\u5012\u8BA1\u65F6\uFF08false = \u79D2\u8868\uFF09"
  },
  Preheating: {
    ru: "\u041F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043D\u0430\u0433\u0440\u0435\u0432",
    pt: "Pr\xE9-aquecimento",
    nl: "Voorverwarmen",
    fr: "Pr\xE9chauffage",
    it: "Preriscaldamento",
    es: "Precalentando",
    pl: "Podgrzewanie wst\u0119pne",
    uk: "\u041F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0454 \u043D\u0430\u0433\u0440\u0456\u0432\u0430\u043D\u043D\u044F",
    "zh-cn": "\u9884\u70ED\u4E2D"
  },
  "Scale active": {
    ru: "\u0412\u0435\u0441\u044B \u0430\u043A\u0442\u0438\u0432\u043D\u044B",
    pt: "Balan\xE7a ativa",
    nl: "Weegschaal actief",
    fr: "Balance active",
    it: "Bilancia attiva",
    es: "B\xE1scula activa",
    pl: "Waga aktywna",
    uk: "\u0412\u0430\u0433\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u0456",
    "zh-cn": "\u79E4\u5DF2\u542F\u7528"
  },
  Turbo: {
    ru: "\u0422\u0443\u0440\u0431\u043E",
    pt: "Turbo",
    nl: "Turbo",
    fr: "Turbo",
    it: "Turbo",
    es: "Turbo",
    pl: "Turbo",
    uk: "\u0422\u0443\u0440\u0431\u043E",
    "zh-cn": "\u6DA1\u8F6E"
  },
  "Last message": {
    ru: "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435",
    pt: "\xDAltima mensagem",
    nl: "Laatste bericht",
    fr: "Dernier message",
    it: "Ultimo messaggio",
    es: "\xDAltimo mensaje",
    pl: "Ostatnia wiadomo\u015B\u0107",
    uk: "\u041E\u0441\u0442\u0430\u043D\u043D\u0454 \u043F\u043E\u0432\u0456\u0434\u043E\u043C\u043B\u0435\u043D\u043D\u044F",
    "zh-cn": "\u6700\u540E\u4E00\u6761\u6D88\u606F"
  },
  Recipe: {
    ru: "\u0420\u0435\u0446\u0435\u043F\u0442",
    pt: "Receita",
    nl: "Recept",
    fr: "Recette",
    it: "Ricetta",
    es: "Receta",
    pl: "Przepis",
    uk: "\u0420\u0435\u0446\u0435\u043F\u0442",
    "zh-cn": "\u98DF\u8C31"
  },
  "Recipe id": {
    ru: "ID \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    pt: "ID da receita",
    nl: "Recept-ID",
    fr: "ID de la recette",
    it: "ID della ricetta",
    es: "ID de la receta",
    pl: "ID przepisu",
    uk: "ID \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    "zh-cn": "\u98DF\u8C31 ID"
  },
  "Recipe name": {
    ru: "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    pt: "Nome da receita",
    nl: "Receptnaam",
    fr: "Nom de la recette",
    it: "Nome della ricetta",
    es: "Nombre de la receta",
    pl: "Nazwa przepisu",
    uk: "\u041D\u0430\u0437\u0432\u0430 \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    "zh-cn": "\u98DF\u8C31\u540D\u79F0"
  },
  "Recipe image": {
    ru: "\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    pt: "Imagem da receita",
    nl: "Receptafbeelding",
    fr: "Image de la recette",
    it: "Immagine della ricetta",
    es: "Imagen de la receta",
    pl: "Zdj\u0119cie przepisu",
    uk: "\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u0440\u0435\u0446\u0435\u043F\u0442\u0430",
    "zh-cn": "\u98DF\u8C31\u56FE\u7247"
  },
  Servings: {
    ru: "\u041F\u043E\u0440\u0446\u0438\u0438",
    pt: "Por\xE7\xF5es",
    nl: "Porties",
    fr: "Portions",
    it: "Porzioni",
    es: "Raciones",
    pl: "Porcje",
    uk: "\u041F\u043E\u0440\u0446\u0456\u0457",
    "zh-cn": "\u4EFD\u6570"
  },
  "Current step": {
    ru: "\u0422\u0435\u043A\u0443\u0449\u0438\u0439 \u0448\u0430\u0433",
    pt: "Passo atual",
    nl: "Huidige stap",
    fr: "\xC9tape actuelle",
    it: "Passaggio attuale",
    es: "Paso actual",
    pl: "Bie\u017C\u0105cy krok",
    uk: "\u041F\u043E\u0442\u043E\u0447\u043D\u0438\u0439 \u043A\u0440\u043E\u043A",
    "zh-cn": "\u5F53\u524D\u6B65\u9AA4"
  },
  "Number of steps": {
    ru: "\u041A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E \u0448\u0430\u0433\u043E\u0432",
    pt: "N\xFAmero de passos",
    nl: "Aantal stappen",
    fr: "Nombre d'\xE9tapes",
    it: "Numero di passaggi",
    es: "N\xFAmero de pasos",
    pl: "Liczba krok\xF3w",
    uk: "\u041A\u0456\u043B\u044C\u043A\u0456\u0441\u0442\u044C \u043A\u0440\u043E\u043A\u0456\u0432",
    "zh-cn": "\u6B65\u9AA4\u6570"
  },
  "Step text": {
    ru: "\u0422\u0435\u043A\u0441\u0442 \u0448\u0430\u0433\u0430",
    pt: "Texto do passo",
    nl: "Staptekst",
    fr: "Texte de l'\xE9tape",
    it: "Testo del passaggio",
    es: "Texto del paso",
    pl: "Tekst kroku",
    uk: "\u0422\u0435\u043A\u0441\u0442 \u043A\u0440\u043E\u043A\u0443",
    "zh-cn": "\u6B65\u9AA4\u5185\u5BB9"
  },
  "Step title": {
    ru: "\u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u0448\u0430\u0433\u0430",
    pt: "T\xEDtulo do passo",
    nl: "Staptitel",
    fr: "Titre de l'\xE9tape",
    it: "Titolo del passaggio",
    es: "T\xEDtulo del paso",
    pl: "Tytu\u0142 kroku",
    uk: "\u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u043A\u0440\u043E\u043A\u0443",
    "zh-cn": "\u6B65\u9AA4\u6807\u9898"
  },
  Debug: {
    ru: "\u041E\u0442\u043B\u0430\u0434\u043A\u0430",
    pt: "Depura\xE7\xE3o",
    nl: "Foutopsporing",
    fr: "D\xE9bogage",
    it: "Debug",
    es: "Depuraci\xF3n",
    pl: "Debugowanie",
    uk: "\u041D\u0430\u043B\u0430\u0433\u043E\u0434\u0436\u0435\u043D\u043D\u044F",
    "zh-cn": "\u8C03\u8BD5"
  },
  "Last raw message": {
    ru: "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u043D\u0435\u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435",
    pt: "\xDAltima mensagem bruta",
    nl: "Laatste ruwe bericht",
    fr: "Dernier message brut",
    it: "Ultimo messaggio grezzo",
    es: "\xDAltimo mensaje sin procesar",
    pl: "Ostatnia surowa wiadomo\u015B\u0107",
    uk: "\u041E\u0441\u0442\u0430\u043D\u043D\u0454 \u043D\u0435\u043E\u0431\u0440\u043E\u0431\u043B\u0435\u043D\u0435 \u043F\u043E\u0432\u0456\u0434\u043E\u043C\u043B\u0435\u043D\u043D\u044F",
    "zh-cn": "\u6700\u540E\u4E00\u6761\u539F\u59CB\u6D88\u606F"
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NAME_TRANSLATIONS
});
//# sourceMappingURL=names.js.map
