// Mon Routeur : ouvre la page d'administration du routeur dans une fenêtre dédiée.
package main

import (
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	adresseParDefaut = "http://192.168.1.1/index.html#"
	titre            = "Mon Routeur"

	mbRetryCancel = 0x05
	mbIconError   = 0x10
	mbIconWarning = 0x30
	idRetry       = 4
)

var messageBoxW = syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")

func message(texte string, options uintptr) int {
	t, _ := syscall.UTF16PtrFromString(texte)
	c, _ := syscall.UTF16PtrFromString(titre)
	r, _, _ := messageBoxW.Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), options)
	return int(r)
}

// lireAdresse utilise routeur.txt (placé à côté du .exe) s'il existe.
func lireAdresse() string {
	exe, err := os.Executable()
	if err != nil {
		return adresseParDefaut
	}
	data, err := os.ReadFile(filepath.Join(filepath.Dir(exe), "routeur.txt"))
	if err != nil {
		return adresseParDefaut
	}
	s := strings.TrimSpace(strings.TrimPrefix(string(data), "\ufeff"))
	if s == "" {
		return adresseParDefaut
	}
	if !strings.Contains(s, "://") {
		s = "http://" + s
	}
	return s
}

func joignable(u *url.URL) bool {
	port := u.Port()
	if port == "" {
		port = "80"
		if u.Scheme == "https" {
			port = "443"
		}
	}
	c, err := net.DialTimeout("tcp", net.JoinHostPort(u.Hostname(), port), 3*time.Second)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

// trouverNavigateur cherche Edge puis Chrome, qui savent ouvrir une fenêtre "application".
func trouverNavigateur() string {
	chemins := []string{
		`Microsoft\Edge\Application\msedge.exe`,
		`Google\Chrome\Application\chrome.exe`,
	}
	for _, chemin := range chemins {
		for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			base := os.Getenv(v)
			if base == "" {
				continue
			}
			p := filepath.Join(base, chemin)
			if _, err := os.Stat(p); err == nil {
				return p
			}
		}
	}
	return ""
}

func main() {
	adresse := lireAdresse()
	u, err := url.Parse(adresse)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		message("Adresse invalide dans routeur.txt :\n"+adresse, mbIconError)
		return
	}

	for !joignable(u) {
		txt := "Routeur introuvable à l'adresse " + u.Host + ".\n\n" +
			"Vérifiez que le PC est connecté au Wi-Fi (ou au câble) du routeur, " +
			"puis cliquez sur Réessayer."
		if message(txt, mbRetryCancel|mbIconWarning) != idRetry {
			return
		}
	}

	if nav := trouverNavigateur(); nav != "" {
		if exec.Command(nav, "--app="+adresse, "--window-size=1100,750").Start() == nil {
			return
		}
	}
	// Sinon : navigateur par défaut.
	if exec.Command("rundll32", "url.dll,FileProtocolHandler", adresse).Start() != nil {
		message("Impossible d'ouvrir un navigateur.\nAdresse : "+adresse, mbIconError)
	}
}
