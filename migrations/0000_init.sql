CREATE TABLE "optimization_results" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"region" varchar NOT NULL,
	"forecast_method" varchar NOT NULL,
	"energy_focus" text[] NOT NULL,
	"cost_weight" double precision NOT NULL,
	"optimized_cost" double precision NOT NULL,
	"baseline_cost" double precision NOT NULL,
	"optimized_emissions" double precision NOT NULL,
	"baseline_emissions" double precision NOT NULL,
	"optimized_reliability" double precision NOT NULL,
	"baseline_reliability" double precision NOT NULL,
	"optimized_renewable_share" double precision NOT NULL,
	"baseline_renewable_share" double precision NOT NULL,
	"energy_mix_data" jsonb NOT NULL,
	"price_data" jsonb NOT NULL,
	"emission_data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"sid" varchar PRIMARY KEY NOT NULL,
	"sess" jsonb NOT NULL,
	"expire" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar,
	"first_name" varchar,
	"last_name" varchar,
	"profile_image_url" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "optimization_results" ADD CONSTRAINT "optimization_results_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "IDX_session_expire" ON "sessions" USING btree ("expire");