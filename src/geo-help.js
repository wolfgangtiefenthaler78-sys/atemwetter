/* Atemwetter – Hilfe, wenn der Standort nicht geht. Eigener Programmteil: Er lädt erst, wenn jemand ihn braucht. */
export function geoHelp(code, app, IOS){
  if(code===1) return app
    ? 'Die App darf deinen Standort nicht verwenden. So erlaubst du es: ' + (IOS ? 'Einstellungen › Apps › Atemwetter › Standort › „Beim Verwenden der App“.' : 'Android-Einstellungen › Apps › Atemwetter › Berechtigungen › Standort › „Nur während der Nutzung“.')
    : IOS ? 'Dein iPhone blockiert den Standort für Atemwetter. So erlaubst du es: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites. Dann die Seite neu laden.'
    : 'Dein Browser blockiert den Standort für diese Seite. So erlaubst du es: links neben der Adresse auf das Schloss tippen › Standort › Zulassen. Dann die Seite neu laden.';
  if(code===2) return 'Der Standort ist am Gerät gerade nicht verfügbar. Ist der Standortdienst (GPS) eingeschaltet? Am Handy: von oben wischen › „Standort“ antippen.';
  return 'Die Standortbestimmung hat zu lange gedauert. Am besten im Freien oder mit eingeschaltetem WLAN nochmals versuchen.';
}
