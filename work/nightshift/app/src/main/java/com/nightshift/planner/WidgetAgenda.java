package com.nightshift.planner;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

final class WidgetAgenda {
    private static List<JSONObject> objects(JSONArray array) {
        List<JSONObject> result = new ArrayList<>();
        if (array != null) for (int i = 0; i < array.length(); i++) {
            JSONObject object = array.optJSONObject(i);
            if (object != null) result.add(object);
        }
        return result;
    }
    private static boolean has(JSONArray array, String value) {
        if (array != null) for (int i = 0; i < array.length(); i++) if (value.equals(array.optString(i))) return true;
        return false;
    }
    private static double pills(String value) {
        String[] parts = value.split("/");
        return Double.parseDouble(parts[0]) / (parts.length == 2 ? Double.parseDouble(parts[1]) : 1);
    }
    private static double remaining(JSONObject medicine) {
        if (medicine.optString("initialPills").isEmpty()) return Double.NaN;
        double left = pills(medicine.optString("initialPills"));
        JSONArray history = medicine.optJSONArray("history");
        if (history != null) {
            for (JSONObject entry : objects(history)) left -= pills(entry.optString("pills"));
        } else {
            for (JSONObject dose : objects(medicine.optJSONArray("doses"))) {
                JSONArray taken = dose.optJSONArray("takenDates");
                if (taken != null) left -= taken.length() * pills(dose.optString("pills"));
            }
        }
        return Math.max(0,left);
    }
    private static boolean weekday(JSONObject item, LocalDate date) {
        return has(item.optJSONArray("days"), String.valueOf(date.getDayOfWeek().getValue() % 7));
    }
    private static final class Event {
        final String time, label, section, id;
        Event(String time,String label,String section,String id){
            this.time=time;this.label=label;this.section=section;this.id=id;
        }
        Row row(String line,LocalDate date){
            return new Row(line,section,id,date.toString());
        }
        String line(boolean twelve) {
            if (time.isEmpty()) return label;
            String clock = twelve ? LocalTime.parse(time).format(DateTimeFormatter.ofPattern("h:mm a")) : time;
            return clock + "   " + label;
        }
    }
    static final class Row {
        final String line,section,id,date;
        Row(String line,String section,String id,String date){
            this.line=line;this.section=section;this.id=id;this.date=date;
        }
    }
    static final class Agenda {
        final List<Row> rows=new ArrayList<>();
        final List<String> lines = new ArrayList<>();
        long nextRefresh = Long.MAX_VALUE;
    }
    static Agenda rows(JSONObject state, ZonedDateTime now, int mask, boolean twelve) {
        return rows(state,now,mask,twelve,new JSONObject());
    }
    private static boolean hidden(JSONObject settings,JSONObject item){
        return has(settings.optJSONArray("hidden"),item.optString("id"));
    }
    static Agenda rows(JSONObject state,ZonedDateTime now,int mask,boolean twelve,JSONObject settings){
        LocalDate today=now.toLocalDate();
        LocalTime boundary=LocalTime.parse(state.optString("dayStart","00:00"));
        LocalDate base=now.toLocalTime().isBefore(boundary)?today.minusDays(1):today;
        Agenda agenda=new Agenda();
        List<Row> rows=agenda.rows;
        agenda.nextRefresh=base.plusDays(1).atTime(boundary).atZone(now.getZone()).toInstant().toEpochMilli();
        List<Row> anytime=new ArrayList<>();
        for(int offset=0;offset<2;offset++){
            LocalDate date=base.plusDays(offset);
            if(offset==1&&boundary.equals(LocalTime.MIDNIGHT))break;
            List<Event> events=calendar(state,date,mask,settings,base,boundary);
            Collections.sort(events,Comparator.comparing(e->e.time));
            for(Event e:events){
                if(e.time.isEmpty()){
                    if(today.equals(date))anytime.add(e.row(e.label,date));
                    continue;
                }
                LocalTime time=LocalTime.parse(e.time);
                if(time.isBefore(boundary)!=(offset==1))continue;
                if(settings.optBoolean("upcoming")){
                    long until=date.atTime(time).atZone(now.getZone()).plusMinutes(1).toInstant().toEpochMilli();
                    if(until<=now.toInstant().toEpochMilli())continue;
                    agenda.nextRefresh=Math.min(agenda.nextRefresh,until);
                }
                rows.add(e.row((date.equals(today)?"":date.format(DateTimeFormatter.ofPattern("EEE"))+" · ")+e.line(twelve),date));
            }
        }
        rows.addAll(anytime);
        subscriptions(state,now,mask,agenda,settings);
        List<JSONObject> players=objects(state.optJSONArray("csPlayers"));
        players.sort((a,b)->Long.compare(finished(b),finished(a)));
        if((mask&64)!=0)for(JSONObject p:players){
            if(has(settings.optJSONArray("hidden"),"cs:"+p.optString("name")))continue;
            JSONArray matches=p.optJSONArray("matches");
            JSONObject latest=matches==null?null:matches.optJSONObject(0);
            String name=p.optString("name");
            long current=now.toInstant().toEpochMilli();
            if(latest!=null&&(finished(p)<current-FaceitData.DAY||finished(p)>current))latest=null;
            String info=p.optString("error",p.has("checked")?"No matches in 24h":"No synced result");
            if(latest!=null){
                StringBuilder form=new StringBuilder();
                for(int i=0;i<Math.min(5,matches.length());i++){
                    long expiry=matches.optJSONObject(i).optLong("finished")+FaceitData.DAY+1;
                    if(expiry<=current)break;
                    agenda.nextRefresh=Math.min(agenda.nextRefresh,expiry);
                    String outcome=matches.optJSONObject(i).optString("outcome");
                    form.append(outcome.equals("Win")?"W":outcome.equals("Loss")?"L":"·");
                }
                String rating=latest.optString("rating");
                if(rating.isEmpty()&&latest.has("enteredRating"))rating=latest.optString("enteredRating")+"*";
                String score=latest.optString("score").replaceAll("\\s*[:/-]\\s*",":");
                String time=java.time.Instant.ofEpochMilli(latest.optLong("finished")).atZone(now.getZone()).format(DateTimeFormatter.ofPattern(twelve?"MMM d h:mm a":"MMM d HH:mm"));
                info=form+" · "+latest.optString("map")+" "+score;
                if(!rating.isEmpty())info+=" · "+rating;
                if(settings.optBoolean("resultDetails",false))info+="\n"+time+(latest.optString("kd").isEmpty()?"":" · K/D "+latest.optString("kd"));
            }
            rows.add(new Row(name+" · "+info,"cs2",name,""));
        }
        int limit=settings.optInt("limit",0);
        if(limit>0&&rows.size()>limit)rows.subList(limit,rows.size()).clear();
        if(rows.isEmpty())rows.add(new Row("Nothing to show","schedule","",""));
        for(Row row:rows)agenda.lines.add(row.line);
        return agenda;
    }
    private static long finished(JSONObject p){
        JSONArray matches=p.optJSONArray("matches");
        return matches==null||matches.length()==0?0:matches.optJSONObject(0).optLong("finished");
    }
    private static List<Event> calendar(JSONObject state,LocalDate today,int mask,JSONObject settings,LocalDate base,LocalTime boundary){
        boolean hideDone=settings.optBoolean("hideDone");
        List<Event> events = new ArrayList<>();
        String day = today.toString();
        Map<String, String> linkedTimes = new HashMap<>();
        List<Event> sleepEvents = new ArrayList<>();
        sleep(sleepEvents, linkedTimes, state, today.minusDays(1), today);
        sleep(sleepEvents, linkedTimes, state, today, today);
        if ((mask & 1) != 0) events.addAll(sleepEvents);
        for (JSONObject b : objects(state.optJSONArray("blocks"))) {
            String fixed = b.optString("date");
            if (fixed.isEmpty() ? weekday(b, today) && !has(b.optJSONArray("skippedDates"), day) : fixed.equals(day)) {
                String time = b.optString("time");
                if (fixed.isEmpty()) linkedTimes.putIfAbsent("block:" + b.optString("id"), time);
                else linkedTimes.put("block:" + b.optString("id"), time);
                if (b.has("seriesId")) linkedTimes.put("block:" + b.optString("seriesId"), time);
                if ((mask & 2) != 0 && !hidden(settings,b)) events.add(new Event(time,b.optString("title"),"routine",b.optString("id")));
            }
        }
        if ((mask & 4) != 0) for (JSONObject t : objects(state.optJSONArray("tasks"))) {
            String due = t.optString("date");
            if (hidden(settings,t)||t.optBoolean("done") || due.compareTo(day) > 0) continue;
            if (due.equals(base.toString()) && !today.equals(base) && !t.optString("time").isEmpty()
                    && !LocalTime.parse(t.optString("time")).isBefore(boundary)) continue;
            String title = t.optString("title");
            if (!due.isEmpty() && due.compareTo(day) < 0) events.add(new Event("",title+" · Overdue "+due,"tasks",t.optString("id")));
            else events.add(new Event(t.optString("time"),title,"tasks",t.optString("id")));
        }
        if ((mask & 8) != 0) for (JSONObject med : objects(state.optJSONArray("medicines"))) {
            if(hidden(settings,med))continue;
            String start = med.optString("startDate"), end = med.optString("endDate");
            if (start.compareTo(day) > 0 || (!end.isEmpty() && end.compareTo(day) < 0)) continue;
            int interval = med.optInt("intervalDays");
            if (interval > 0 ? start.isEmpty() || (today.toEpochDay() - LocalDate.parse(start).toEpochDay()) % interval != 0
                    : !weekday(med, today)) continue;
            String finished = med.optString("finishedOn");
            if (!finished.isEmpty() && finished.compareTo(day) < 0) continue;
            String note = settings.optBoolean("notes",true)?med.optString("note").trim():"";
            double left=remaining(med);
            boolean archived = finished.equals(day) || left<0.0000000005;
            for (JSONObject dose : objects(med.optJSONArray("doses"))) {
                boolean taken = has(dose.optJSONArray("takenDates"), day);
                if ((archived && !taken)||(hideDone&&taken)) continue;
                String attachment = dose.optString("attach");
                String time = attachment.isEmpty() ? dose.optString("time") : linkedTimes.get(attachment);
                String pills = dose.optString("pills");
                if (taken) {
                    for (JSONObject entry : objects(med.optJSONArray("history"))) {
                        if (!day.equals(entry.optString("date")) || !dose.optString("id").equals(entry.optString("doseId"))) continue;
                        pills = entry.optString("pills", pills);
                        if (time == null) time = entry.optString("time");
                        break;
                    }
                    if (time == null) time = "";
                }
                if (time == null) continue;
                String amount = pills + ("1".equals(pills) || pills.matches("1/[0-9]+") ? " pill" : " pills");
                events.add(new Event(time, med.optString("name") + " · " + amount
                        + (taken ? " · Taken" : "")
                        + (settings.optBoolean("stock")&&!Double.isNaN(left)?" · "+java.math.BigDecimal.valueOf(left).setScale(3,java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()+" left":"")
                        + (note.isEmpty() ? "" : "\n" + note),"medicine",dose.optString("id")));
            }
        }
        if((mask&32)!=0)for(JSONObject w:objects(state.optJSONArray("workouts"))){
            if(hidden(settings,w)||has(w.optJSONArray("skip"),day))continue;
            LocalDate start=LocalDate.parse(w.optString("start"));
            String end=w.optString("end");
            if(today.isBefore(start)||(!end.isEmpty()&&end.compareTo(day)<0))continue;
            String mode=w.optString("repeat");
            if("weekly".equals(mode)?!weekday(w,today):"interval".equals(mode)?
                (today.toEpochDay()-start.toEpochDay())%Math.max(1,w.optInt("interval"))!=0:!today.equals(start))continue;
            boolean done=has(w.optJSONArray("done"),day);
            if(done&&hideDone)continue;
            String text=w.optString("title")+" · "+w.optInt("minutes")+" min"+(done?" · Done":"");
            if(settings.optBoolean("moves"))for(JSONObject move:objects(w.optJSONArray("moves")))text+="\n"+move.optString("name")+" "+move.optString("target");
            events.add(new Event(w.optString("time"),text,"workout",w.optString("id")));
        }
        return events;
    }
    private static void subscriptions(JSONObject state,ZonedDateTime now,int mask,Agenda agenda,JSONObject settings){
        LocalDate today=now.toLocalDate();
        List<Row> rows=agenda.rows;
        if ((mask & 16) != 0) for (JSONObject sub : objects(state.optJSONArray("subscriptions"))) {
            if(hidden(settings,sub))continue;
            LocalDate start = LocalDate.parse(sub.optString("start"));
            int duration = sub.optInt("duration");
            LocalDate end;
            switch (sub.optString("unit")) {
                case "day": end = start.plusDays(duration); break;
                case "week": end = start.plusWeeks(duration); break;
                case "year": end = start.plusYears(duration); break;
                default: end = start.plusMonths(duration);
            }
            long untilStart = start.toEpochDay() - today.toEpochDay();
            long left = end.toEpochDay() - today.toEpochDay();
            String status = untilStart > 0 ? "Starts in " + days(untilStart) : left == 0 ? "Expired today"
                    : left < 0 ? "Expired " + days(-left) + " ago" : days(left) + " left";
            String purchaseTime = sub.optString("startTime");
            if (!purchaseTime.isEmpty()) {
                LocalTime time = LocalTime.parse(purchaseTime);
                long startMs = start.atTime(time).atZone(now.getZone()).toInstant().toEpochMilli();
                long endMs = end.atTime(time).atZone(now.getZone()).toInstant().toEpochMilli();
                long current = now.toInstant().toEpochMilli(), hour = 3600000L;
                long delta = current < startMs ? startMs-current : endMs-current;
                String remaining = span(Math.abs(delta) / hour);
                if (current < startMs) status = "Starts in " + remaining;
                else if (delta == 0) status = "Expired now";
                else if (delta < 0) status = "Expired " + remaining + " ago";
                else status = Character.toUpperCase(remaining.charAt(0)) + remaining.substring(1) + " left";
                long untilChange = delta > 0 ? Math.min(delta,delta % hour + 1) : hour - (-delta % hour);
                agenda.nextRefresh = Math.min(agenda.nextRefresh,current + (delta == 0 ? 1000 : untilChange));
            }
            rows.add(new Row(sub.optString("name")+" · "+status,"subscriptions",sub.optString("id"),""));
        }

    }
    private static String days(long count) { return count + (count == 1 ? " day" : " days"); }
    private static String span(long hours) {
        if (hours == 0) return "less than 1 hour";
        long days = hours / 24, rest = hours % 24;
        String tail = rest + (rest == 1 ? " hour" : " hours");
        if (days == 0) return tail;
        return days(days) + (rest == 0 ? "" : " " + tail);
    }
    private static void sleep(List<Event> events, Map<String, String> linkedTimes, JSONObject state, LocalDate start, LocalDate today) {
        JSONObject overrides = state.optJSONObject("sleepOverrides");
        JSONObject night = overrides == null ? null : overrides.optJSONObject(start.toString());
        JSONArray weekly = state.optJSONArray("sleep");
        if (night == null && weekly != null) night = weekly.optJSONObject(start.getDayOfWeek().getValue() % 7);
        if (night != null && night.optBoolean("noSleep")) return;
        if (night == null) night = new JSONObject();
        List<JSONObject> periods = objects(night.optJSONArray("extra"));
        periods.add(0, night);
        for (int i = 0; i < periods.size(); i++) {
            JSONObject p = periods.get(i);
            String bed = p.optString("bed", "23:00"), wake = p.optString("wake", "07:00");
            if (start.equals(today)) {
                events.add(new Event(bed,"Bedtime","sleep",start.toString()));
                linkedTimes.put("bed:" + (i + 1), bed);
            }
            LocalDate wakeDay = wake.compareTo(bed) <= 0 ? start.plusDays(1) : start;
            if (wakeDay.equals(today)) {
                events.add(new Event(wake,"Wake up","sleep",start.toString()));
                linkedTimes.putIfAbsent("wake:" + (i + 1), wake);
            }
        }
    }
}
