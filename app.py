"""Run with: streamlit run app.py."""
import os

import pandas as pd
import psycopg
import streamlit as st

st.set_page_config(page_title="DeliveryIQ", layout="wide")
st.title("DeliveryIQ")
st.caption("Olist marketplace · historical Brazilian orders · delivery reliability")

dsn = os.environ.get("DELIVERYIQ_DSN")
if not dsn:
    st.error("Set DELIVERYIQ_DSN and load the CSVs before opening the dashboard.")
    st.stop()


@st.cache_data(ttl=30)
def read(dsn):
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM order_metrics ORDER BY order_id")
        return pd.DataFrame(cur.fetchall(), columns=[col.name for col in cur.description])


try:
    all_orders = read(dsn)
except psycopg.Error:
    st.error("Could not read DeliveryIQ. Check the connection and run the data load.")
    st.stop()

if all_orders.empty:
    st.info("No orders loaded.")
    st.stop()

states = sorted(all_orders.customer_state.unique())
months = sorted(all_orders.order_month.dropna().unique())
scol, mcol = st.columns(2)
chosen_states = scol.multiselect("Destination state (leave blank for all)", states)
chosen_months = mcol.multiselect("Purchase month (leave blank for all)", months,
                                format_func=lambda d: d.strftime("%Y-%m"))
data = all_orders
if chosen_states:
    data = data[data.customer_state.isin(chosen_states)]
if chosen_months:
    data = data[data.order_month.isin(chosen_months)]

eligible = data[data.sla_status == "eligible"].copy()
late = eligible[eligible.late == True]  # noqa: E712
cols = st.columns(4)
cols[0].metric("Eligible delivered orders", f"{len(eligible):,}")
cols[1].metric("Late orders", f"{len(late):,}")
cols[2].metric("Late rate", f"{len(late)/len(eligible):.1%}" if len(eligible) else "—")
cols[3].metric("Excluded orders", f"{len(data)-len(eligible):,}")
st.caption("Late means delivered after the promised calendar date. Rates exclude undelivered orders and missing or invalid dates.")

if not eligible.empty:
    eligible["late"] = eligible["late"].astype(int)
    by_month = eligible.groupby("order_month")["late"].agg(late_rate="mean", orders="size")
    summary = eligible.groupby("customer_state")["late"].agg(
        eligible_orders="size", late_orders="sum", late_rate="mean")
    st.subheader("Late-rate trend by purchase month")
    st.line_chart(by_month["late_rate"].mul(100).rename("Late rate (%)"))
    st.subheader("Where are late orders concentrated?")
    order = st.radio("Rank by", ["Late orders", "Late rate"], horizontal=True)
    sort = {"Late orders": ["late_orders", "eligible_orders"], "Late rate": ["late_rate", "eligible_orders"]}[order]
    st.dataframe(summary.sort_values(sort, ascending=False).assign(
        late_rate=lambda d: d.late_rate.mul(100).round(2)).rename(
        columns={"late_rate": "Late rate (%)"}))
    st.subheader("Where does time accumulate?")
    stages = eligible.dropna(subset=["pre_carrier_days", "in_transit_days"]).copy()
    if not stages.empty:
        cols2 = ["pre_carrier_days", "in_transit_days"]
        stages[cols2] = stages[cols2].astype(float)
        agg = stages.groupby("late")[cols2].median().round(2)
        agg.insert(0, "Orders with usable handoff", stages.groupby("late").size())
        st.dataframe(agg.rename(index={0: "On time", 1: "Late"}, columns={
            "pre_carrier_days": "Median days before carrier", "in_transit_days": "Median days in transit"}))
        st.caption(f"Handoff coverage: {len(stages):,} of {len(eligible):,} eligible orders. "
                   "These are pooled descriptions, not matched comparisons or causal estimates.")
    else:
        st.info("No eligible orders with a usable carrier handoff for these filters.")
else:
    st.info("No eligible delivered orders for these filters.")

with st.expander("Excluded orders by reason and status"):
    excluded = data[data.sla_status != "eligible"]
    st.dataframe(excluded.groupby(["sla_status", "status"]).size().rename("orders").reset_index(),
                 hide_index=True)
