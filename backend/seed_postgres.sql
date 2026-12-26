-- Metro Ford Service — PostgreSQL Dummy Seed Data
-- Default login password for all seeded staff & customer accounts: Ford@2026!

-- 1. Service Types
INSERT INTO service_types (id, name, category, estimated_duration, base_price) VALUES
  ('63674363-07d1-550c-ab9e-5afd2dc1473c', 'General Service', 'SERVICE', 1, 2499.00),
  ('7e1e0642-4715-54e3-8887-bd77aa6b5ec2', 'Specialist Repair', 'REPAIR', 1, 4999.00)
ON CONFLICT DO NOTHING;

-- 2. Vehicle Models (5 Supported Ford Models, 3 Variants Each = 15 Rows)
INSERT INTO vehicle_models (id, code, model_name, variant, fuel_type, year_range, body_style, engine_options) VALUES
  -- Ford F-150
  ('6d17c8fe-26f4-5631-8fa1-f9b20a93c9de', 'f150', 'Ford F-150', 'XLT 4x4', 'PETROL', '2020-2026', 'Pickup Truck', '3.5L EcoBoost V6 / 5.0L V8'),
  ('94636aed-5a16-5c84-814e-3bbc26fe9514', 'f150_lariat', 'Ford F-150', 'Lariat PowerBoost', 'HYBRID', '2021-2026', 'Pickup Truck', '3.5L PowerBoost Full Hybrid V6'),
  ('61431429-fb03-55ec-9cea-2191b11bb98a', 'f150_raptor', 'Ford F-150', 'Raptor R', 'PETROL', '2022-2026', 'Pickup Truck', '3.5L High-Output EcoBoost / 5.2L V8'),
  -- Ford Explorer
  ('7d72dc20-097a-5950-959d-4a361a06cc80', 'explorer', 'Ford Explorer', 'Limited', 'PETROL', '2020-2026', 'SUV', '2.3L EcoBoost I4 / 3.0L V6'),
  ('0c7d7256-4605-5e0b-a869-ce126c014eef', 'explorer_st', 'Ford Explorer', 'ST AWD', 'PETROL', '2020-2026', 'SUV', '3.0L Twin-Turbo EcoBoost V6'),
  ('97b4277f-c6de-56a8-ac1b-d46cbeac917b', 'explorer_platinum', 'Ford Explorer', 'Platinum Hybrid', 'HYBRID', '2021-2026', 'SUV', '3.3L V6 Hybrid'),
  -- Ford Mustang Mach-E
  ('c7a956be-c124-5b27-9e89-e01f5f5b07b5', 'mustang', 'Ford Mustang Mach-E', 'Premium AWD', 'ELECTRIC', '2021-2026', 'Electric SUV', '75.7 kWh / 98.8 kWh Dual Motor'),
  ('971665bd-afb1-578b-95e9-f4a944ea8a64', 'mustang_select', 'Ford Mustang Mach-E', 'Select RWD', 'ELECTRIC', '2021-2026', 'Electric SUV', '72 kWh Standard Range Single Motor'),
  ('40d37834-6943-56c9-8003-bbc4581dfb7a', 'mustang_gt', 'Ford Mustang Mach-E', 'GT Performance AWD', 'ELECTRIC', '2022-2026', 'Electric SUV', '91 kWh Extended Range Dual Motor'),
  -- Ford Escape
  ('6a794f9a-0971-5a07-8520-e076c8fda17a', 'escape', 'Ford Escape', 'Titanium Hybrid', 'HYBRID', '2020-2026', 'Compact SUV', '2.5L iVCT Atkinson Hybrid'),
  ('b8ad9c62-b513-53e8-8154-d1b352acdfa0', 'escape_active', 'Ford Escape', 'Active EcoBoost', 'PETROL', '2020-2026', 'Compact SUV', '1.5L EcoBoost I3'),
  ('f55ea898-375c-5634-bb30-b321b956ac3b', 'escape_phev', 'Ford Escape', 'ST-Line Plug-In Hybrid', 'HYBRID', '2021-2026', 'Compact SUV', '2.5L PHEV 14.4 kWh'),
  -- Ford Bronco
  ('f0789445-e9e0-57da-8533-466f307ad265', 'bronco', 'Ford Bronco', 'Outer Banks', 'PETROL', '2021-2026', 'Off-Road SUV', '2.7L EcoBoost V6'),
  ('1f3e07d3-a5ae-5cee-a86e-6d907c1db3fe', 'bronco_bigbend', 'Ford Bronco', 'Big Bend 4x4', 'PETROL', '2021-2026', 'Off-Road SUV', '2.3L EcoBoost I4'),
  ('5816a5c0-a787-5a58-b84f-0d6f97279a04', 'bronco_badlands', 'Ford Bronco', 'Badlands Sasquatch', 'PETROL', '2021-2026', 'Off-Road SUV', '2.7L Twin-Turbo EcoBoost V6')
ON CONFLICT (code) DO NOTHING;

-- 3. Staff Users (Password: Ford@2026!)
INSERT INTO users (id, name, email, username, password_hash, role, skills, is_active, role_group, bay_number) VALUES
  ('1379006c-4c87-5824-8b31-5043db60b291', 'System Admin', 'admin@metroford.com', 'admin', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'ADMIN', '[]'::jsonb, true, NULL, NULL),
  ('ef40d113-bd56-5dd7-b83a-26031b71bef5', 'Priya Menon', 'manager@metroford.com', 'manager', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'SERVICE_MANAGER', '[]'::jsonb, true, NULL, NULL),
  ('ca62e92d-630b-5cc0-a252-01711c0dd863', 'Rohan Kapoor', 'desk@metroford.com', 'desk', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'SERVICE_DESK', '[]'::jsonb, true, NULL, NULL),
  ('904c8687-351a-5317-afd1-17976f479225', 'Sanjay Nair', 'inventory@metroford.com', 'inventory', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'INVENTORY_MANAGER', '[]'::jsonb, true, NULL, NULL),
  ('5b10bd12-35c5-566e-ab0f-758cf3abd584', 'Amit Patel', 'amit.gs@metroford.com', 'amit.gs', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'TECHNICIAN', '["general_service"]'::jsonb, true, 'GENERAL', 'Bay 01'),
  ('5343deb0-7ce1-514b-aa44-a913c6737a37', 'Suresh Verma', 'suresh.gs@metroford.com', 'suresh.gs', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'TECHNICIAN', '["general_service"]'::jsonb, true, 'GENERAL', 'Bay 02'),
  ('6242e2b8-50a0-53ac-8e44-39d1570ff54e', 'Vikram Rao', 'vikram.rep@metroford.com', 'vikram.rep', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'TECHNICIAN', '["brakes","suspension_steering"]'::jsonb, true, 'REPAIR', 'Bay 06'),
  ('b81ac00d-d831-53ae-a795-68f99db63d13', 'Manoj Tiwari', 'manoj.rep@metroford.com', 'manoj.rep', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'TECHNICIAN', '["brakes","engine_mechanical"]'::jsonb, true, 'REPAIR', 'Bay 07'),
  ('50559f16-398d-5359-a2d7-d2b13c626686', 'Deepak Joshi', 'deepak.rep@metroford.com', 'deepak.rep', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', 'TECHNICIAN', '["electrical","ac_cooling"]'::jsonb, true, 'REPAIR', 'Bay 08')
ON CONFLICT (email) DO NOTHING;

-- 4. Customers (Password: Ford@2026!)
INSERT INTO customers (id, name, email, password_hash, phone, address) VALUES
  ('b1153926-b88e-571d-97b0-b60c3d613977', 'Aarav Sharma', 'aarav.sharma@example.com', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', '+91 98400 10100', '12 Anna Salai, Chennai'),
  ('56162de3-434c-553a-bb2d-c72662fcdc7c', 'Diya Nair', 'diya.nair@example.com', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', '+91 98400 10101', '45 MG Road, Bengaluru'),
  ('c24b7a45-154c-5d8e-b3f6-803dcef2fad0', 'Kabir Mehta', 'kabir.mehta@example.com', '$argon2id$v=19$m=65536,t=3,p=4$S9NazuKYq9YxjS76EkO0MQ$KheuhVMiH80+5ly5mDCnflepi/F1GKPkmBH+ZtRbZic', '+91 98400 10102', '88 Linking Road, Mumbai')
ON CONFLICT (email) DO NOTHING;

-- 5. Vehicles
INSERT INTO vehicles (id, customer_id, vehicle_model_id, registration_number, manufacturing_year, vin, color, odometer_km) VALUES
  ('60082cb3-a6d0-52f0-9d4c-b5b08d9f8d63', 'b1153926-b88e-571d-97b0-b60c3d613977', '6d17c8fe-26f4-5631-8fa1-f9b20a93c9de', 'TN09MF1001', 2024, '1FTEW1EP0MFA10001', 'Oxford White', 18500),
  ('7687d49b-b3d6-59cb-bfa8-d7d3f97c32b8', '56162de3-434c-553a-bb2d-c72662fcdc7c', '7d72dc20-097a-5950-959d-4a361a06cc80', 'KA01MF1002', 2023, '1FMSK8FH0PGA10002', 'Agate Black', 24200),
  ('35e01a4d-b9b7-5b04-b85b-fed00288b25a', 'c24b7a45-154c-5d8e-b3f6-803dcef2fad0', 'c7a956be-c124-5b27-9e89-e01f5f5b07b5', 'MH02MF1003', 2025, '3FMTK3SU0SMA10003', 'Grabber Blue', 9400)
ON CONFLICT (registration_number) DO NOTHING;

-- 6. Parts & Inventory Stock
INSERT INTO parts (id, part_number, name, category, compatible_models, unit_price, reorder_level) VALUES
  ('fd4a7938-2c81-57a0-819a-9074c72051fa', 'MFS-OIL-101', 'Motorcraft 5W-30 Full Synthetic Oil (5L)', 'engine_mechanical', '["f150","explorer","escape","bronco"]'::jsonb, 2800.00, 5),
  ('b222b2a9-b904-569e-9b4b-f24f6531fd8b', 'MFS-BRK-301', 'Front Ceramic Brake Pad Set', 'brakes', '["f150","explorer","mustang","escape","bronco"]'::jsonb, 4200.00, 5),
  ('27a2e188-25c8-537b-be75-a78e56a31be5', 'MFS-AC-401', 'Cabin HEPA Filter & AC Evaporator Kit', 'ac_cooling', '["f150","explorer","mustang","escape","bronco"]'::jsonb, 1650.00, 4),
  ('710ee1eb-ba1d-599b-9b40-eaf787e939f2', 'MFS-ELC-501', '12V AGM Auxiliary Battery', 'electrical', '["mustang","escape","explorer"]'::jsonb, 9500.00, 3),
  ('6f103cc7-463e-59ac-901e-835aef2cf5d6', 'MFS-SUS-601', 'Front Control Arm & Alignment Bushings', 'suspension_steering', '["f150","bronco","explorer"]'::jsonb, 6400.00, 3)
ON CONFLICT (part_number) DO NOTHING;

INSERT INTO inventory_stock (id, part_id, on_hand_qty, reserved_qty) VALUES
  ('5aa03d13-8a90-540c-8de0-9bf1d56e06df', 'fd4a7938-2c81-57a0-819a-9074c72051fa', 25, 0),
  ('1b26aa27-d95c-50ac-91ee-2ef0c54dd087', 'b222b2a9-b904-569e-9b4b-f24f6531fd8b', 18, 1),
  ('ba52dfa9-43e6-5adf-a588-44fa571e3546', '27a2e188-25c8-537b-be75-a78e56a31be5', 14, 0),
  ('a9d69b6c-9e5f-5d12-974f-5ac35d20cd6c', '710ee1eb-ba1d-599b-9b40-eaf787e939f2', 8, 0),
  ('688e0012-a148-5afe-8e87-60488c0b39f3', '6f103cc7-463e-59ac-901e-835aef2cf5d6', 10, 0)
ON CONFLICT (part_id) DO NOTHING;

-- 7. Sample Bookings & Allocations
INSERT INTO bookings (id, customer_id, vehicle_id, service_type_id, booking_date, customer_concern, status, duration_days, source, booking_number) VALUES
  ('497c1b65-01ac-5893-b9ad-5613be0c87e3', 'b1153926-b88e-571d-97b0-b60c3d613977', '60082cb3-a6d0-52f0-9d4c-b5b08d9f8d63', '63674363-07d1-550c-ab9e-5afd2dc1473c', (CURRENT_DATE + INTERVAL '1 day' + TIME '10:00'), '20,000 km periodic oil and filter service', 'CONFIRMED', 1, 'STAFF', 'BK-1001'),
  ('8a6a2b6a-b5b9-51fb-99f6-9e45771c75b5', '56162de3-434c-553a-bb2d-c72662fcdc7c', '7687d49b-b3d6-59cb-bfa8-d7d3f97c32b8', '7e1e0642-4715-54e3-8887-bd77aa6b5ec2', (CURRENT_DATE + TIME '09:30'), 'Front brake grinding noise during braking', 'IN_PROGRESS', 1, 'AI_ASSISTANT', 'BK-1002')
ON CONFLICT (booking_number) DO NOTHING;

INSERT INTO booking_allocations (id, booking_id, allocation_date, service_category) VALUES
  ('1482ef5e-c5fb-572e-9e0e-a09d11b18569', '497c1b65-01ac-5893-b9ad-5613be0c87e3', (CURRENT_DATE + INTERVAL '1 day')::date, 'GENERAL'),
  ('d8e4c0cb-eeb7-5aa0-8347-eaae754ab319', '8a6a2b6a-b5b9-51fb-99f6-9e45771c75b5', CURRENT_DATE, 'REPAIR')
ON CONFLICT DO NOTHING;

-- 8. Sample Active Service Order, Checklist, Inspection, Proposal & Task (for BK-1002)
INSERT INTO service_orders (id, booking_id, odometer, concern, status, check_in_at, service_type, initial_notes, repair_plan_status) VALUES
  ('1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', '8a6a2b6a-b5b9-51fb-99f6-9e45771c75b5', 24250, 'Front brake grinding noise during braking', 'IN_PROGRESS', NOW(), 'REPAIR', 'Checked in at reception', 'APPROVED')
ON CONFLICT (booking_id) DO NOTHING;

INSERT INTO service_checklists (id, service_order_id, item_key, label, is_required, status) VALUES
  ('7964a978-8ae6-55da-a709-fa3631caa099', '1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', 'visual_walkaround', 'Exterior & Underbody Walkaround', true, 'COMPLETED'),
  ('7f993edd-94d1-53e4-847e-0d24b35b6d5f', '1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', 'road_test', 'Post-Repair Road Test & Noise Check', true, 'PENDING')
ON CONFLICT DO NOTHING;

INSERT INTO inspections (id, service_order_id, technician_user_id, odometer_reading, findings, observations, inspection_status, repair_category_id, estimated_days, recommended_part_ids, recorded_at) VALUES
  ('78c7ca7a-0fac-5cfc-946d-b7c81ea3a006', '1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', 'ef40d113-bd56-5dd7-b83a-26031b71bef5', 24250, 'Front brake pads worn below 2mm', 'Slight pedal pulsation on test drive', 'COMPLETED', 'brakes', 1, '["b222b2a9-b904-569e-9b4b-f24f6531fd8b"]'::jsonb, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO repair_proposals (id, service_order_id, revision_no, items, estimated_total, manager_status, customer_status, estimated_days, notes) VALUES
  ('81857c41-427d-5ba7-9c41-d6746c628338', '1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', 1, '[{"part_number":"MFS-BRK-301","title":"Replace Front Ceramic Brake Pads","qty":1,"unit_price":4200}]'::jsonb, 4200.00, 'APPROVED', 'APPROVED', 1, 'Approved by manager and customer')
ON CONFLICT DO NOTHING;

INSERT INTO service_tasks (id, service_order_id, description, task_type, required_skill, assigned_user_id, status, assigned_at) VALUES
  ('384a4947-9f60-5442-978b-66fc2fb198c1', '1b12e1ed-3f55-5ac6-a312-44ea8f71bff0', 'Replace Front Ceramic Brake Pads & Inspect Rotors', 'REPAIR', 'brakes', '6242e2b8-50a0-53ac-8e44-39d1570ff54e', 'ASSIGNED', NOW())
ON CONFLICT DO NOTHING;
