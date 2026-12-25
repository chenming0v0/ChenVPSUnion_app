package control

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestWorkgroupsCRUDMigrationAndRBAC(t *testing.T) {
	api := fixture(t, true)

	listGroups := func(client *testApp) []workgroup {
		t.Helper()
		w := client.request("GET", "/groups", nil)
		if w.Code != 200 {
			t.Fatalf("GET /groups 返回 %d: %s", w.Code, w.Body)
		}
		var out []workgroup
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}

	initial := listGroups(api)
	if len(initial) != 1 || initial[0].MemberCount != 1 {
		t.Fatalf("初始工作组异常: %+v", initial)
	}
	defaultGroup := initial[0]

	// 无法删除最后一个工作组
	api.call(t, "DELETE", "/groups/"+defaultGroup.ID, nil, 400)

	// 创建工作组与校验
	api.call(t, "POST", "/groups", M{"name": "   "}, 400)
	created := api.call(t, "POST", "/groups", M{"name": "生产运维组", "description": "负责核心节点"}, 200)
	prodID := created["id"].(string)
	if created["description"] != "负责核心节点" || created["memberCount"].(float64) != 0 {
		t.Fatalf("创建工作组返回异常: %+v", created)
	}
	api.call(t, "POST", "/groups", M{"name": "生产运维组"}, 409)

	// 编辑重命名与说明
	api.call(t, "PATCH", "/groups/"+prodID, M{}, 400)
	api.call(t, "PATCH", "/groups/"+prodID, M{"name": defaultGroup.Name}, 409)
	updated := api.call(t, "PATCH", "/groups/"+prodID, M{"name": "核心生产组", "description": "高可用集群"}, 200)
	if updated["name"] != "核心生产组" || updated["description"] != "高可用集群" {
		t.Fatalf("更新工作组异常: %+v", updated)
	}
	api.call(t, "PATCH", "/groups/missing-id", M{"name": "不存在"}, 404)

	// 创建普通成员与受限管理员，验证成员归属与 RBAC
	viewer := api.call(t, "POST", "/members", M{
		"name": "只读访客", "email": "viewer@example.org", "password": testPass,
		"role": "Viewer", "groupId": defaultGroup.ID, "serverIds": []string{},
		"includeFutureHosts": false, "permissions": []string{"server:read"},
	}, 200)
	viewerID := viewer["id"].(string)

	adminRes := api.call(t, "POST", "/members", M{
		"name": "运维管理员", "email": "admin@example.org", "password": testPass,
		"role": "Admin", "groupId": defaultGroup.ID, "serverIds": []string{},
		"includeFutureHosts": false, "permissions": []string{"server:read", "team:admin"},
	}, 200)
	adminID := adminRes["id"].(string)
	admin := &testApp{App: api.App, h: api.h}
	login := admin.request("POST", "/auth/login", M{"email": "admin@example.org", "password": testPass})
	if login.Code != 200 {
		t.Fatal(login.Body)
	}
	admin.cookie = login.Result().Cookies()[0]

	// 查 Owner ID
	ownerInfo := api.call(t, "GET", "/me", nil, 200)["user"].(map[string]any)
	ownerID := ownerInfo["id"].(string)

	// 非 Owner 管理员不能把 Owner 移到别的工作组，也不能删除包含 Owner 的工作组
	admin.call(t, "POST", "/groups/"+prodID+"/members", M{"userIds": []string{ownerID}}, 403)
	admin.call(t, "DELETE", "/groups/"+defaultGroup.ID+"?targetGroupId="+prodID, nil, 403)

	// 非 Owner 管理员可以将可管理成员与自己移入目标工作组
	admin.call(t, "POST", "/groups/"+prodID+"/members", M{"userIds": []string{}}, 400)
	admin.call(t, "POST", "/groups/"+prodID+"/members", M{"userIds": []string{viewerID, adminID}}, 200)

	// Owner 可以将自己移入目标工作组，且保留原组空置
	api.call(t, "POST", "/groups/"+prodID+"/members", M{"userIds": []string{ownerID}}, 200)

	afterMove := listGroups(api)
	counts := map[string]int{}
	for _, g := range afterMove {
		counts[g.ID] = g.MemberCount
	}
	if counts[prodID] != 3 || counts[defaultGroup.ID] != 0 {
		t.Fatalf("移动后工作组人数不对: %+v", counts)
	}

	// 删除含成员工作组未传 targetGroupId 或传自身应报 400
	api.call(t, "DELETE", "/groups/"+prodID, nil, 400)
	api.call(t, "DELETE", "/groups/"+prodID+"?targetGroupId="+prodID, nil, 400)
	api.call(t, "DELETE", "/groups/"+prodID+"?targetGroupId=nope", nil, 400)

	// Owner 带目标工作组删除非空工作组，成员应全部迁移至 defaultGroup
	deleted := api.call(t, "DELETE", "/groups/"+prodID+"?targetGroupId="+defaultGroup.ID, nil, 200)
	if deleted["moved"].(float64) != 3 {
		t.Fatalf("应迁移 3 名成员，实际: %+v", deleted)
	}

	// 新建一个空工作组并直接删除
	temp := api.call(t, "POST", "/groups", M{"name": "临时空组"}, 200)
	tempID := temp["id"].(string)
	emptyDel := api.call(t, "DELETE", "/groups/"+tempID, nil, 200)
	if emptyDel["moved"].(float64) != 0 {
		t.Fatalf("空组删除不应迁移成员: %+v", emptyDel)
	}

	finalGroups := listGroups(api)
	if len(finalGroups) != 1 || finalGroups[0].ID != defaultGroup.ID || finalGroups[0].MemberCount != 3 {
		t.Fatalf("最终工作组状态异常: %+v", finalGroups)
	}

	auditBody := api.request("GET", "/audit", nil).Body.String()
	for _, action := range []string{"group.create", "group.update", "group.assign", "group.delete"} {
		if !strings.Contains(auditBody, action) {
			t.Fatalf("审计日志缺少 %s: %s", action, auditBody)
		}
	}
}
