import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || "https://vtdrwsdjtfleaslrmhxk.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_ROLE_KEY) {
  console.error(
    "Missing SUPABASE_SERVICE_ROLE_KEY. Set it in PowerShell first:\n  $env:SUPABASE_SERVICE_ROLE_KEY = 'YOUR_SERVICE_ROLE_KEY'",
  );
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || "MsgiDemo@2026";

const DEMO_USERS = [
  { email: "arjun.kumar@msgione.demo", full_name: "Arjun Kumar", institution_code: "MSEC", role: "alumni", job_title: "Senior Software Engineer", company: "Zoho", city: "Chennai", headline: "Building scalable cloud products at Zoho", graduation_year: 2021, degree: "B.E.", specialization: "Computer Science" },
  { email: "priya.nair@msgione.demo", full_name: "Priya Nair", institution_code: "MSEC", role: "alumni", job_title: "Product Manager", company: "Freshworks", city: "Chennai", headline: "SaaS Product Strategy & Growth", graduation_year: 2020, degree: "B.E.", specialization: "Information Technology" },
  { email: "karthik.subramanian@msgione.demo", full_name: "Karthik Subramanian", institution_code: "MSEC", role: "alumni", job_title: "Security Engineer", company: "Cisco", city: "Bengaluru", headline: "AppSec, VAPT & Cloud Security", graduation_year: 2022, degree: "B.E.", specialization: "Computer Science" },
  { email: "divya.ramesh@msgione.demo", full_name: "Divya Ramesh", institution_code: "MSSM", role: "alumni", job_title: "Business Analyst", company: "Deloitte", city: "Hyderabad", headline: "Strategy & Digital Transformation", graduation_year: 2021, degree: "MBA", specialization: "Finance & Analytics" },
  { email: "vikram.shankar@msgione.demo", full_name: "Vikram Shankar", institution_code: "MSEC", role: "alumni", job_title: "ML Engineer", company: "TCS Research", city: "Chennai", headline: "Applied AI & Computer Vision", graduation_year: 2023, degree: "B.E.", specialization: "Electronics & Communication" },
  { email: "sneha.venkatesh@msgione.demo", full_name: "Sneha Venkatesh", institution_code: "MCW", role: "alumni", job_title: "UX Designer", company: "PayPal", city: "Chennai", headline: "Design Systems & Mobile Experiences", graduation_year: 2020, degree: "B.Sc.", specialization: "Computer Science" },
  { email: "rahul.balaji@msgione.demo", full_name: "Rahul Balaji", institution_code: "MSSM", role: "alumni", job_title: "Operations Lead", company: "Amazon", city: "Bengaluru", headline: "Supply Chain & Tech Operations", graduation_year: 2019, degree: "MBA", specialization: "Operations" },
  { email: "meera.krishnan@msgione.demo", full_name: "Meera Krishnan", institution_code: "MCW", role: "alumni", job_title: "Data Scientist", company: "Infosys", city: "Chennai", headline: "Data Pipelines & Predictive Modeling", graduation_year: 2022, degree: "M.Sc.", specialization: "Data Science" },
  { email: "siddharth.mohan@msgione.demo", full_name: "Siddharth Mohan", institution_code: "MSEC", role: "student", job_title: "Final Year Student", company: "MSEC", city: "Chennai", headline: "Full-Stack Developer & Hackathon Builder", graduation_year: 2027, degree: "B.E.", specialization: "Computer Science" },
  { email: "ananya.suresh@msgione.demo", full_name: "Ananya Suresh", institution_code: "MCW", role: "student", job_title: "Student Ambassador", company: "MCW", city: "Chennai", headline: "Community Lead & Aspiring Product Designer", graduation_year: 2027, degree: "B.Sc.", specialization: "Visual Communication" },
];

async function run() {
  const { data: listRes } = await admin.auth.admin.listUsers({ perPage: 200 });
  const existingByEmail = new Map(
    (listRes?.users ?? []).map((u) => [u.email?.toLowerCase(), u]),
  );

  const createdRows = [];

  for (const u of DEMO_USERS) {
    let userId = existingByEmail.get(u.email.toLowerCase())?.id;

    if (!userId) {
      const { data, error } = await admin.auth.admin.createUser({
        email: u.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: {
          full_name: u.full_name,
          institution_code: u.institution_code,
        },
      });
      if (error) {
        console.error(`Failed to create ${u.email}:`, error.message);
        continue;
      }
      userId = data.user.id;
    }

    const now = new Date().toISOString();
    await admin.from("profiles").upsert(
      {
        user_id: userId,
        full_name: u.full_name,
        role: u.role,
        account_status: "active",
        is_verified: true,
        headline: u.headline,
        job_title: u.job_title,
        company: u.company,
        city: u.city,
        country: "India",
        institution_code: u.institution_code,
        walkthrough_completed: true,
        walkthrough_completed_at: now,
        updated_at: now,
      },
      { onConflict: "user_id" },
    );

    const { data: existingRec } = await admin
      .from("academic_records")
      .select("id")
      .eq("user_id", userId)
      .limit(1);

    if (!existingRec || existingRec.length === 0) {
      await admin.from("academic_records").insert({
        user_id: userId,
        degree: u.degree,
        specialization: u.specialization,
        graduation_year: u.graduation_year,
        is_current: u.role === "student",
      });
    }

    createdRows.push({
      Name: u.full_name,
      Email: u.email,
      Password: DEMO_PASSWORD,
      Inst: u.institution_code,
    });
  }

  console.table(createdRows);
  console.log("Done! All 10 users are verified and ready to log in.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});