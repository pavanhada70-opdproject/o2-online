// Apna Chulha shop PC program.
// Runs the restaurant system on the shop Wi-Fi, so waiter phones, the kitchen screen and the billing
// counter work together even when the internet is off. When the internet is on it keeps the online
// server (apnachulha.opdmanager.in) in step, so the owner sees everything from anywhere.
// It speaks the same API as public/api.php and serves the same screens.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

//go:embed web/index.html web/app.js web/seed.json
var webFS embed.FS

// Set at build time with -ldflags -X (never stored in the code repository).
var (
	CloudURL  = ""
	ShopKey   = ""
	SuperID   = ""
	SuperHash = ""
	StartPins = ""
	BuildVer  = "dev"
)

type raw = json.RawMessage

var (
	mu      sync.Mutex
	dataDir string
	loc     *time.Location
	IDF     = map[string]string{"bills": "no", "kots": "no", "menu": "id", "users": "id", "orders": "table", "voids": "id", "dues": "id", "exp": "id"}
	DAILY   = []string{"bills", "voids", "exp"}
	READ    = map[string][]string{"cashier": {"menu", "areas", "orders", "kots", "bills", "voids", "dues", "set", "ctr"}, "captain": {"menu", "areas", "orders", "kots", "set", "ctr"}, "kitchen": {"menu", "kots", "set"}}
	WRITE   = map[string][]string{"cashier": {"menu", "orders", "kots", "bills", "voids", "dues", "ctr"}, "captain": {"orders", "kots", "ctr"}, "kitchen": {"menu", "kots"}}
	cloud   = struct {
		sync.Mutex
		OK   bool
		Last int64
		Err  string
	}{}
	addrs []string
)

/* ---------- files ---------- */

func path(f string) string { return filepath.Join(dataDir, f) }
func readJSON(f string, v any) bool {
	b, err := os.ReadFile(path(f))
	if err != nil {
		return false
	}
	return json.Unmarshal(b, v) == nil
}
func writeJSON(f string, v any) {
	var buf bytes.Buffer
	e := json.NewEncoder(&buf)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		log.Println("save", f, err)
		return
	}
	p := path(f)
	os.MkdirAll(filepath.Dir(p), 0700)
	t := p + ".tmp"
	if err := os.WriteFile(t, bytes.TrimRight(buf.Bytes(), "\n"), 0600); err != nil {
		log.Println("save", f, err)
		return
	}
	os.Remove(p + ".old")
	os.Rename(p, p+".old") // Windows cannot rename over a file
	if err := os.Rename(t, p); err != nil {
		os.Rename(p+".old", p)
		log.Println("save", f, err)
	}
	os.Remove(p + ".old")
}
func enc(v any) []byte {
	var buf bytes.Buffer
	e := json.NewEncoder(&buf)
	e.SetEscapeHTML(false)
	e.Encode(v)
	return bytes.TrimRight(buf.Bytes(), "\n")
}
func compact(r raw) string {
	if len(r) == 0 {
		return "null"
	}
	var b bytes.Buffer
	if json.Compact(&b, r) != nil {
		return string(r)
	}
	return b.String()
}

/* ---------- state ---------- */

type State struct {
	Rev int
	Day string
	K   map[string]raw
}

func businessDay(t time.Time) string { return t.In(loc).Add(-5 * time.Hour).Format("2006-01-02") }

func loadState() *State {
	m := map[string]raw{}
	if !readJSON("state.json", &m) {
		b, _ := webFS.ReadFile("web/seed.json")
		json.Unmarshal(b, &m)
		pins := map[string]string{}
		json.Unmarshal([]byte(StartPins), &pins)
		var users []map[string]any
		json.Unmarshal(m["users"], &users)
		for _, u := range users {
			id, _ := u["id"].(string)
			if p, ok := pins[id]; ok {
				u["pin"] = p
			} else {
				u["pin"] = randPin()
			}
		}
		m["users"] = enc(users)
		m["_rev"] = raw("1")
		m["_day"] = enc(businessDay(time.Now()))
		writeJSON("state.json", m)
	}
	s := &State{K: map[string]raw{}}
	json.Unmarshal(m["_rev"], &s.Rev)
	json.Unmarshal(m["_day"], &s.Day)
	for k, v := range m {
		if !strings.HasPrefix(k, "_") {
			s.K[k] = v
		}
	}
	return s
}
func saveState(s *State) {
	m := map[string]raw{}
	for k, v := range s.K {
		m[k] = v
	}
	m["_rev"] = enc(s.Rev)
	m["_day"] = enc(s.Day)
	writeJSON("state.json", m)
}
func randPin() string {
	b := make([]byte, 4)
	rand.Read(b)
	n := (uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])) % 1000000
	return fmt.Sprintf("%06d", n)
}

func arr(r raw) []raw {
	var a []raw
	json.Unmarshal(r, &a)
	return a
}
func obj(r raw) map[string]raw {
	var o map[string]raw
	if json.Unmarshal(r, &o) != nil {
		return nil
	}
	return o
}
func truthy(r raw) bool {
	s := compact(r)
	return s != "" && s != "null" && s != "false" && s != "0" && s != `""`
}
func num(r raw) float64 { var f float64; json.Unmarshal(r, &f); return f }

type Hist map[string]map[string][]raw // day -> list name -> records

// Close the old business day: bills, edits and expenses go to the month's history file.
func rollover(s *State) bool {
	today := businessDay(time.Now())
	if s.Day == today || s.Day == "" {
		if s.Day == "" {
			s.Day = today
			return true
		}
		return false
	}
	old := s.Day
	m := old[:7]
	saveCopy := map[string]raw{}
	for k, v := range s.K {
		saveCopy[k] = v
	}
	saveCopy["_day"] = enc(old)
	writeJSON("backup/state-"+old+".json", saveCopy)
	h := Hist{}
	readJSON("history/"+m+".json", &h)
	rec := h[old]
	if rec == nil {
		rec = map[string][]raw{}
	}
	for _, k := range DAILY {
		rec[k] = append(rec[k], arr(s.K[k])...)
		s.K[k] = raw("[]")
	}
	var keep, done []raw
	for _, k := range arr(s.K["kots"]) {
		if truthy(obj(k)["billed"]) {
			done = append(done, k)
		} else {
			keep = append(keep, k)
		}
	}
	rec["kots"] = append(rec["kots"], done...)
	s.K["kots"] = listRaw(keep)
	var dues []raw
	cut := float64(time.Now().Add(-30 * 24 * time.Hour).UnixMilli())
	for _, d := range arr(s.K["dues"]) {
		p := num(obj(d)["paidTs"])
		if p == 0 || p > cut {
			dues = append(dues, d)
		}
	}
	s.K["dues"] = listRaw(dues)
	h[old] = rec
	writeJSON("history/"+m+".json", h)
	// remember to send this closed day to the online server
	var pend []string
	readJSON("sync-pending.json", &pend)
	writeJSON("sync-pending.json", append(pend, old))
	s.Day = today
	s.Rev++
	files, _ := filepath.Glob(path("backup/state-*.json"))
	for _, f := range files {
		if st, err := os.Stat(f); err == nil && time.Since(st.ModTime()) > 45*24*time.Hour {
			os.Remove(f)
		}
	}
	return true
}
func listRaw(a []raw) raw {
	if len(a) == 0 {
		return raw("[]")
	}
	return enc(a)
}

/* ---------- merging two copies (same rules as private/lib.php) ---------- */

func idOf(x raw, idf string) (raw, bool) {
	if idf == "" {
		return nil, false
	}
	o := obj(x)
	if o == nil {
		return nil, false
	}
	v, ok := o[idf]
	return v, ok
}
func ikey(x raw, idf string) string {
	if v, ok := idOf(x, idf); ok {
		var s string
		if json.Unmarshal(v, &s) == nil {
			return "k:" + s
		}
		return "k:" + compact(v)
	}
	return "j:" + compact(x)
}

var tailNum = regexp.MustCompile(`^(.*?)(\d+)$`)

func renum(x raw, idf string, taken map[string]bool) raw {
	v, _ := idOf(x, idf)
	var str string
	isStr := json.Unmarshal(v, &str) == nil
	if !isStr {
		str = compact(v)
	}
	mm := tailNum.FindStringSubmatch(str)
	if mm == nil {
		return x
	}
	n, _ := strconv.Atoi(mm[2])
	var nv string
	for {
		n++
		nv = mm[1] + strconv.Itoa(n)
		if !taken["k:"+nv] {
			break
		}
	}
	taken["k:"+nv] = true
	o := map[string]any{}
	d := json.NewDecoder(bytes.NewReader(x))
	d.UseNumber()
	d.Decode(&o)
	if isStr {
		o[idf] = nv
	} else {
		o[idf] = n
	}
	return enc(o)
}

// onlyAdd: staff can add bills and log entries; only the owner can change or delete them.
// Built from the server's own copy, so a screen cannot get round it by sending a doctored base.
func onlyAdd(k string, srv, base, cur raw) raw {
	S0, C0 := arrOK(srv), arrOK(cur)
	out := []raw{}
	if S0 != nil {
		out = append(out, *S0...)
	}
	if C0 == nil {
		return enc(out)
	}
	idf := IDF[k]
	S := map[string]string{}
	taken := map[string]bool{}
	for _, x := range out {
		S[ikey(x, idf)] = compact(x)
		taken[ikey(x, idf)] = true
	}
	B := map[string]bool{}
	if B0 := arrOK(base); B0 != nil {
		for _, x := range *B0 {
			B[ikey(x, idf)] = true
		}
	}
	for _, c := range *C0 {
		key := ikey(c, idf)
		if sv, ok := S[key]; ok {
			if sv != compact(c) && !B[key] {
				out = append(out, renum(c, idf, taken))
			}
		} else if !B[key] {
			out = append(out, c)
			taken[key] = true
		}
	}
	return enc(out)
}
func merge(k string, srv, base, cur raw) raw {
	if k == "ctr" {
		o := map[string]any{}
		d := json.NewDecoder(bytes.NewReader(orNull(srv)))
		d.UseNumber()
		d.Decode(&o)
		if o == nil {
			o = map[string]any{}
		}
		for f, v := range obj(cur) {
			a, _ := strconv.ParseFloat(fmt.Sprint(o[f]), 64)
			b := num(v)
			if b > a {
				o[f] = int64(b)
			} else if o[f] == nil {
				o[f] = int64(a)
			}
		}
		return enc(o)
	}
	if compact(base) == compact(srv) {
		return cur
	}
	B0, S0, C0 := arrOK(base), arrOK(srv), arrOK(cur)
	if B0 == nil || S0 == nil || C0 == nil {
		return cur
	}
	idf := IDF[k]
	B := map[string]string{}
	for _, x := range *B0 {
		B[ikey(x, idf)] = compact(x)
	}
	S := map[string]raw{}
	taken := map[string]bool{}
	for _, x := range *S0 {
		key := ikey(x, idf)
		S[key] = x
		taken[key] = true
	}
	out := []raw{}
	seen := map[string]bool{}
	for _, c := range *C0 {
		key := ikey(c, idf)
		seen[key] = true
		bv, inB := B[key]
		sv, inS := S[key]
		if inB && compact(c) == bv {
			if inS {
				out = append(out, sv)
			}
			continue
		}
		if !inB && inS && compact(c) != compact(sv) && (k == "bills" || k == "kots") {
			out = append(out, sv, renum(c, idf, taken))
			continue
		}
		out = append(out, c)
	}
	for _, x := range *S0 {
		key := ikey(x, idf)
		if _, b := B[key]; !seen[key] && !b {
			out = append(out, x)
		}
	}
	return listRaw(out)
}
func orNull(r raw) raw {
	if len(r) == 0 {
		return raw("null")
	}
	return r
}
func arrOK(r raw) *[]raw {
	t := bytes.TrimSpace(r)
	if len(t) == 0 || t[0] != '[' {
		return nil
	}
	var a []raw
	if json.Unmarshal(t, &a) != nil {
		return nil
	}
	return &a
}

/* ---------- logins ---------- */

type User struct {
	ID, Name, Role, Pin string
	On                  bool
	Super               bool
}
type Sess struct {
	U    string `json:"u"`
	Role string `json:"role"`
	PinH string `json:"pinh"`
	Exp  int64  `json:"exp"`
}

func sha(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func users(s *State) []User {
	var a []map[string]any
	json.Unmarshal(s.K["users"], &a)
	var out []User
	for _, u := range a {
		x := User{On: true}
		x.ID, _ = u["id"].(string)
		x.Name, _ = u["name"].(string)
		x.Role, _ = u["role"].(string)
		x.Pin = fmt.Sprint(u["pin"])
		if on, ok := u["on"].(bool); ok {
			x.On = on
		}
		out = append(out, x)
	}
	return out
}
func findUser(s *State, id string) *User {
	for _, u := range users(s) {
		if u.ID == id {
			uu := u
			return &uu
		}
	}
	return nil
}
func superUser() *User {
	return &User{ID: "__super", Name: "OPD Manager", Role: "owner", On: true, Super: true}
}
func isSuper(id, pw string) bool {
	return SuperID != "" && SuperHash != "" && id != "" && strings.EqualFold(id, SuperID) &&
		bcrypt.CompareHashAndPassword([]byte(SuperHash), []byte(pw)) == nil
}
func sessionUser(r *http.Request, s *State) *User {
	t := r.Header.Get("X-Token")
	if t == "" {
		return nil
	}
	ss := map[string]Sess{}
	readJSON("sessions.json", &ss)
	x, ok := ss[sha(t)]
	if !ok || x.Exp < time.Now().Unix() {
		return nil
	}
	if x.U == "__super" {
		if x.PinH != sha(SuperHash) {
			return nil
		}
		return superUser()
	}
	u := findUser(s, x.U)
	if u == nil || !u.On || u.Role != x.Role || subtle.ConstantTimeCompare([]byte(x.PinH), []byte(sha(u.Pin))) != 1 {
		return nil
	}
	return u
}
func allowed(list []string, k string) bool {
	for _, x := range list {
		if x == k {
			return true
		}
	}
	return false
}
func filterFor(s *State, role string) map[string]raw {
	o := map[string]raw{}
	for k, v := range s.K {
		if role == "owner" || allowed(READ[role], k) {
			o[k] = v
		}
	}
	if role != "owner" {
		delete(o, "users")
	}
	return o
}

/* ---------- reports ---------- */

type Tot struct {
	Bills int     `json:"bills"`
	Sales float64 `json:"sales"`
	Coll  float64 `json:"coll"`
	Exp   float64 `json:"exp"`
}

func dayTotals(rec map[string][]raw) Tot {
	var t Tot
	for _, b := range rec["bills"] {
		o := obj(b)
		if truthy(o["cancelled"]) {
			continue
		}
		t.Bills++
		t.Sales += num(o["total"])
		t.Coll += num(o["paid"])
	}
	for _, e := range rec["exp"] {
		t.Exp += num(obj(e)["amt"])
	}
	return t
}
func stats(s *State) (map[string]Tot, map[string]Tot) {
	days := map[string]Tot{}
	months := map[string]Tot{}
	d0, _ := time.ParseInLocation("2006-01-02", s.Day, loc)
	first := time.Date(d0.Year(), d0.Month(), 1, 12, 0, 0, 0, loc)
	for i := 0; i < 4; i++ {
		m := first.AddDate(0, -i, 0).Format("2006-01")
		h := Hist{}
		readJSON("history/"+m+".json", &h)
		var mt Tot
		for day, rec := range h {
			t := dayTotals(rec)
			days[day] = t
			mt.Sales += t.Sales
			mt.Bills += t.Bills
			mt.Exp += t.Exp
		}
		months[m] = mt
	}
	keys := make([]string, 0, len(days))
	for k := range days {
		keys = append(keys, k)
	}
	sort.Sort(sort.Reverse(sort.StringSlice(keys)))
	if len(keys) > 62 {
		for _, k := range keys[62:] {
			delete(days, k)
		}
	}
	return days, months
}

func shopInfo() map[string]any {
	cloud.Lock()
	defer cloud.Unlock()
	return map[string]any{"local": true, "addrs": addrs, "cloud": CloudURL != "", "ok": cloud.OK, "last": cloud.Last, "err": cloud.Err}
}
func payload(s *State, u *User, withStats bool) map[string]any {
	p := map[string]any{"rev": s.Rev, "day": s.Day, "data": filterFor(s, u.Role), "license": map[string]any{"mode": "free"},
		"me": map[string]any{"id": u.ID, "name": u.Name, "role": u.Role, "super": u.Super}, "shop": shopInfo()}
	if u.Role == "owner" && withStats {
		days, months := stats(s)
		p["stats"] = map[string]any{"days": days, "months": months}
		d0, _ := time.ParseInLocation("2006-01-02", s.Day, loc)
		var ds []string
		var sales []float64
		for i := 6; i >= 1; i-- {
			d := d0.AddDate(0, 0, -i).Format("2006-01-02")
			ds = append(ds, d)
			sales = append(sales, days[d].Sales)
		}
		p["week"] = map[string]any{"days": ds, "sales": sales}
	}
	return p
}

/* ---------- web server ---------- */

func out(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	w.Write(enc(v))
}
func clientIP(r *http.Request) string { h, _, _ := net.SplitHostPort(r.RemoteAddr); return h }

func api(w http.ResponseWriter, r *http.Request) {
	a := r.URL.Query().Get("a")
	body, _ := io.ReadAll(io.LimitReader(r.Body, 20<<20))
	mu.Lock()
	defer mu.Unlock()
	s := loadState()
	if rollover(s) {
		saveState(s)
	}
	switch a {
	case "login":
		var in struct{ User, Pin string }
		json.Unmarshal(body, &in)
		att := map[string][]int64{}
		readJSON("attempts.json", &att)
		now := time.Now().Unix()
		recent := func(k string, win int64) []int64 {
			var o []int64
			for _, t := range att[k] {
				if t > now-win {
					o = append(o, t)
				}
			}
			return o
		}
		ip := clientIP(r)
		mine := recent(ip, 900)
		if len(mine) >= 8 {
			out(w, 429, map[string]string{"error": "Too many wrong tries. Wait 15 minutes and try again."})
			return
		}
		id := strings.ToLower(strings.TrimSpace(in.User))
		ak := "id:" + id
		mineID := recent(ak, 1800)
		if isSuper(id, in.Pin) {
			delete(att, ip)
			writeJSON("attempts.json", att)
			t := newToken()
			ss := map[string]Sess{}
			readJSON("sessions.json", &ss)
			ss[sha(t)] = Sess{U: "__super", Role: "owner", PinH: sha(SuperHash), Exp: now + 7*86400}
			writeJSON("sessions.json", ss)
			p := payload(s, superUser(), true)
			p["token"] = t
			out(w, 200, p)
			return
		}
		if id != "" && len(mineID) >= 10 {
			out(w, 429, map[string]string{"error": "This login is locked for 30 minutes after too many wrong PINs."})
			return
		}
		u := findUser(s, id)
		if u == nil || !u.On || subtle.ConstantTimeCompare([]byte(u.Pin), []byte(in.Pin)) != 1 {
			att[ip] = append(mine, now)
			if id != "" {
				att[ak] = append(mineID, now)
			}
			writeJSON("attempts.json", att)
			out(w, 403, map[string]string{"error": "Wrong user ID or PIN."})
			return
		}
		delete(att, ip)
		delete(att, ak)
		writeJSON("attempts.json", att)
		t := newToken()
		ss := map[string]Sess{}
		readJSON("sessions.json", &ss)
		for k, x := range ss {
			if x.Exp < now {
				delete(ss, k)
			}
		}
		ss[sha(t)] = Sess{U: u.ID, Role: u.Role, PinH: sha(u.Pin), Exp: now + 30*86400}
		writeJSON("sessions.json", ss)
		p := payload(s, u, true)
		p["token"] = t
		out(w, 200, p)
	case "logout":
		ss := map[string]Sess{}
		readJSON("sessions.json", &ss)
		delete(ss, sha(r.Header.Get("X-Token")))
		writeJSON("sessions.json", ss)
		out(w, 200, map[string]bool{"ok": true})
	case "state":
		u := sessionUser(r, s)
		if u == nil {
			out(w, 401, map[string]string{"error": "login"})
			return
		}
		out(w, 200, payload(s, u, true))
	case "rev":
		u := sessionUser(r, s)
		if u == nil {
			out(w, 401, map[string]string{"error": "login"})
			return
		}
		out(w, 200, map[string]any{"rev": s.Rev, "day": s.Day, "today": businessDay(time.Now()), "mode": "free", "shop": shopInfo()})
	case "sync":
		u := sessionUser(r, s)
		if u == nil {
			out(w, 401, map[string]string{"error": "login"})
			return
		}
		var in struct {
			Changes map[string]struct {
				Base raw `json:"base"`
				Cur  raw `json:"cur"`
			} `json:"changes"`
		}
		json.Unmarshal(body, &in)
		changed := false
		for k, ch := range in.Changes {
			if k == "" || k[0] == '_' || ch.Cur == nil || !(u.Role == "owner" || allowed(WRITE[u.Role], k)) {
				continue
			}
			var nv raw
			if u.Role != "owner" && (k == "bills" || k == "voids") {
				nv = onlyAdd(k, s.K[k], ch.Base, ch.Cur)
			} else {
				nv = merge(k, s.K[k], ch.Base, ch.Cur)
			}
			if k == "users" {
				nv = keepOwner(nv)
				if nv == nil {
					continue
				}
			}
			if compact(nv) != compact(s.K[k]) {
				s.K[k] = nv
				changed = true
			}
		}
		if changed {
			s.Rev++
			saveState(s)
		}
		out(w, 200, payload(s, u, false))
	case "history":
		u := sessionUser(r, s)
		if u == nil || u.Role != "owner" {
			out(w, 403, map[string]string{"error": "owner only"})
			return
		}
		d := regexp.MustCompile(`[^0-9-]`).ReplaceAllString(r.URL.Query().Get("day"), "")
		h := Hist{}
		if len(d) >= 7 {
			readJSON("history/"+d[:7]+".json", &h)
		}
		var rec any
		if x, ok := h[d]; ok {
			rec = x
		}
		out(w, 200, map[string]any{"day": d, "rec": rec})
	case "backup":
		u := sessionUser(r, s)
		if u == nil || u.Role != "owner" {
			out(w, 403, map[string]string{"error": "owner only"})
			return
		}
		h := map[string]any{}
		files, _ := filepath.Glob(path("history/*.json"))
		for _, f := range files {
			var x any
			b, _ := os.ReadFile(f)
			json.Unmarshal(b, &x)
			h[strings.TrimSuffix(filepath.Base(f), ".json")] = x
		}
		st := map[string]raw{}
		readJSON("state.json", &st)
		w.Header().Set("Content-Disposition", `attachment; filename="apnachulha-backup-`+s.Day+`.json"`)
		out(w, 200, map[string]any{"made": time.Now().Format(time.RFC3339), "state": st, "history": h})
	default:
		out(w, 404, map[string]string{"error": "unknown"})
	}
}

// The owner login can never be removed or switched off.
func keepOwner(r raw) raw {
	var a []map[string]any
	d := json.NewDecoder(bytes.NewReader(r))
	d.UseNumber()
	if d.Decode(&a) != nil {
		return nil
	}
	has := false
	for _, u := range a {
		if u["role"] == "owner" {
			u["on"] = true
			has = true
		}
	}
	if !has {
		return nil
	}
	return enc(a)
}
func newToken() string { b := make([]byte, 24); rand.Read(b); return hex.EncodeToString(b) }

/* ---------- keeping the online server in step ---------- */

var httpc = &http.Client{Timeout: 25 * time.Second}

func syncOnce() error {
	if CloudURL == "" || ShopKey == "" {
		return nil
	}
	mu.Lock()
	s := loadState()
	if rollover(s) {
		saveState(s)
	}
	L := map[string]raw{}
	for k, v := range s.K {
		L[k] = v
	}
	var base map[string]raw
	hasBase := readJSON("sync-base.json", &base)
	var pend []string
	readJSON("sync-pending.json", &pend)
	hist := map[string]any{}
	for _, d := range pend {
		h := Hist{}
		readJSON("history/"+d[:7]+".json", &h)
		if rec, ok := h[d]; ok {
			hist[d] = rec
		}
	}
	usedOffline := s.Rev > 1
	day := s.Day
	mu.Unlock()

	changes := map[string]any{}
	if hasBase || usedOffline {
		for k, v := range L {
			b, ok := base[k]
			if !hasBase || !ok || compact(b) != compact(v) {
				changes[k] = map[string]raw{"base": orNull(b), "cur": v}
			}
		}
	}
	body := enc(map[string]any{"day": day, "changes": changes, "hist": hist})
	req, _ := http.NewRequest("POST", strings.TrimRight(CloudURL, "/")+"/api.php?a=shopsync", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Shop-Key", ShopKey)
	res, err := httpc.Do(req)
	if err != nil {
		return errors.New("no internet")
	}
	defer res.Body.Close()
	rb, _ := io.ReadAll(res.Body)
	if res.StatusCode == 409 {
		if len(hist) > 0 {
			clearPending(pend)
		}
		return errors.New("waiting for the new day on the online server")
	}
	if res.StatusCode != 200 {
		return fmt.Errorf("online server answered %d", res.StatusCode)
	}
	var p struct {
		Day  string         `json:"day"`
		Data map[string]raw `json:"data"`
	}
	if json.Unmarshal(rb, &p) != nil || p.Data == nil {
		return errors.New("online server sent something unexpected")
	}
	mu.Lock()
	defer mu.Unlock()
	s2 := loadState()
	changed := false
	for k, cv := range p.Data {
		var nv raw
		if lv, ok := L[k]; ok {
			nv = merge(k, s2.K[k], lv, cv)
		} else {
			nv = cv
		}
		if k == "users" {
			if x := keepOwner(nv); x != nil {
				nv = x
			}
		}
		if compact(nv) != compact(s2.K[k]) {
			s2.K[k] = nv
			changed = true
		}
	}
	if changed {
		s2.Rev++
		saveState(s2)
	}
	writeJSON("sync-base.json", p.Data)
	if len(hist) > 0 {
		clearPending(pend)
	}
	return nil
}
func clearPending(sent []string) {
	var now []string
	readJSON("sync-pending.json", &now)
	var keep []string
	for _, d := range now {
		if !allowed(sent, d) {
			keep = append(keep, d)
		}
	}
	writeJSON("sync-pending.json", keep)
}
func syncLoop() {
	for {
		err := syncOnce()
		cloud.Lock()
		if err == nil && CloudURL != "" {
			cloud.OK, cloud.Last, cloud.Err = true, time.Now().UnixMilli(), ""
		} else if err != nil {
			cloud.OK, cloud.Err = false, err.Error()
		}
		cloud.Unlock()
		if err != nil {
			time.Sleep(15 * time.Second)
		} else {
			time.Sleep(4 * time.Second)
		}
	}
}

/* ---------- start ---------- */

func localAddrs(port int) []string {
	var out []string
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			if ipn, ok := a.(*net.IPNet); ok && ipn.IP.To4() != nil && ipn.IP.IsPrivate() {
				out = append(out, fmt.Sprintf("http://%s:%d", ipn.IP.String(), port))
			}
		}
	}
	return out
}

func main() {
	port := flag.Int("port", 8080, "port for the shop Wi-Fi")
	dir := flag.String("data", "", "folder for the data (default: next to this program)")
	noOpen := flag.Bool("no-browser", false, "do not open the browser")
	flag.Parse()
	var err error
	if loc, err = time.LoadLocation("Asia/Kolkata"); err != nil {
		loc = time.FixedZone("IST", 5*3600+1800)
	}
	if *dir != "" {
		dataDir = *dir
	} else {
		exe, _ := os.Executable()
		dataDir = filepath.Join(filepath.Dir(exe), "apnachulha-data")
	}
	os.MkdirAll(dataDir, 0700)
	lf, _ := os.OpenFile(path("program.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if lf != nil {
		log.SetOutput(io.MultiWriter(os.Stdout, lf))
	}
	mu.Lock()
	s := loadState()
	if rollover(s) {
		saveState(s)
	}
	mu.Unlock()

	idx, _ := webFS.ReadFile("web/index.html")
	idx = bytes.ReplaceAll(idx, []byte("__VER__"), []byte(BuildVer))
	appjs, _ := webFS.ReadFile("web/app.js")
	mux := http.NewServeMux()
	mux.HandleFunc("/api.php", api)
	mux.HandleFunc("/app.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Write(appjs)
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && r.URL.Path != "/index.html" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Write(idx)
	})
	addrs = localAddrs(*port)
	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", *port))
	if err != nil {
		fmt.Println("\nCould not start: port", *port, "is already in use. Is the program already open?")
		fmt.Println("Press Enter to close.")
		fmt.Scanln()
		os.Exit(1)
	}
	go syncLoop()
	fmt.Println("==============================================")
	fmt.Println(" Apna Chulha shop program is running")
	fmt.Println("==============================================")
	fmt.Println(" On this PC:      http://localhost:" + strconv.Itoa(*port))
	for _, a := range addrs {
		fmt.Println(" Phones on Wi-Fi: " + a)
	}
	if CloudURL != "" {
		fmt.Println(" Online copy:     " + CloudURL)
	}
	fmt.Println(" Data folder:     " + dataDir)
	fmt.Println("\n Keep this window open while the restaurant is working.")
	if !*noOpen {
		openBrowser("http://localhost:" + strconv.Itoa(*port))
	}
	log.Fatal(http.Serve(ln, mux))
}

func openBrowser(u string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	default:
		exec.Command("xdg-open", u).Start()
	}
}
